import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";

import {
  PiSearchRerankError,
  RerankWorkerClient,
  selectExtraFields,
} from "../../src/pi-search/rerank/client";

async function withWorker(
  handler: (body: any) => { status?: number; payload?: unknown },
  run: (url: string, seen: () => any) => Promise<void>,
) {
  let last: any = null;
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      last = JSON.parse(raw || "{}");
      const { status = 200, payload = {} } = handler(last);
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  try {
    await run(`http://127.0.0.1:${port}`, () => last);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

const CANDIDATES = [
  { docid: "a", text: "alpha" },
  { docid: "b", text: "bravo" },
  { docid: "c", text: "charlie" },
];

void test("sends the allowed extra fields and applies the returned order", async () => {
  await withWorker(
    () => ({
      payload: {
        docids: ["c", "a"],
        usage: { prompt_tokens: 900, calls: 1 },
        extra_fields: ["global_query", "reasoning"],
      },
    }),
    async (url, seen) => {
      const client = new RerankWorkerClient({
        workerUrl: url,
        extraFields: ["global_query", "reasoning"],
        depth: 100,
      });
      const out = await client.rerank("q1", "the query", CANDIDATES, 2, {
        globalQuery: "G",
        reasoning: "R",
      });
      assert.deepEqual(out.docids, ["c", "a"]);
      assert.equal(out.failed, false);
      assert.equal(out.usage.promptTokens, 900);
      assert.deepEqual(out.extraFields, ["global_query", "reasoning"]);
      assert.deepEqual(seen().extra_fields, { global_query: "G", reasoning: "R" });
      assert.equal(seen().top_k, 2);
    },
  );
});

void test("a worker failure is retried with backoff and then thrown, never a silent fallback", async () => {
  let requests = 0;
  await withWorker(
    () => {
      requests += 1;
      return { status: 500, payload: { error: "boom" } };
    },
    async (url) => {
      const client = new RerankWorkerClient({
        workerUrl: url,
        depth: 100,
        retryAttempts: 3,
        retryBaseDelayMs: 5,
      });
      await assert.rejects(
        client.rerank("q1", "the query", CANDIDATES, 2, {}),
        (error: unknown) =>
          error instanceof PiSearchRerankError && /after 3 attempts.*HTTP 500/.test(error.message),
      );
      assert.equal(requests, 3, "every attempt reached the worker");
    },
  );
});

void test("an unreachable worker aborts the query instead of continuing on first-stage order", async () => {
  const client = new RerankWorkerClient({
    workerUrl: "http://127.0.0.1:9",
    depth: 100,
    timeoutMs: 500,
    retryAttempts: 2,
    retryBaseDelayMs: 5,
  });
  await assert.rejects(
    client.rerank("q1", "q", CANDIDATES, 3, {}),
    (error: unknown) => error instanceof PiSearchRerankError,
  );
});

void test("never sends more extra fields than the run allows", () => {
  const both = { globalQuery: "G", reasoning: "R" };
  assert.deepEqual(selectExtraFields([], both), {});
  assert.deepEqual(selectExtraFields(["global_query"], both), { global_query: "G" });
  assert.deepEqual(selectExtraFields(["reasoning"], both), { reasoning: "R" });
  assert.deepEqual(selectExtraFields(["global_query", "reasoning"], both), {
    global_query: "G",
    reasoning: "R",
  });
});

void test("an unconfigured client sends no extra fields", async () => {
  await withWorker(
    () => ({ payload: { docids: ["a"], usage: {} } }),
    async (url, seen) => {
      const client = new RerankWorkerClient({ workerUrl: url });
      await client.rerank("q1", "q", CANDIDATES, 1, { globalQuery: "G", reasoning: "R" });
      assert.deepEqual(seen().extra_fields, {});
    },
  );
});

void test("degrades per call when the agent produced no trace", () => {
  assert.deepEqual(
    selectExtraFields(["global_query", "reasoning"], { globalQuery: "G" }),
    { global_query: "G" },
    "an absent field is omitted, not sent empty",
  );
  assert.deepEqual(
    selectExtraFields(["global_query", "reasoning"], { globalQuery: "G", reasoning: "   " }),
    { global_query: "G" },
  );
  assert.deepEqual(selectExtraFields(["global_query", "reasoning"], {}), {});
});

void test("depth caps what is sent to the worker", async () => {
  await withWorker(
    () => ({ payload: { docids: ["a"], usage: {} } }),
    async (url, seen) => {
      const client = new RerankWorkerClient({ workerUrl: url, depth: 2 });
      await client.rerank("q1", "q", CANDIDATES, 1, {});
      assert.equal(seen().candidates.length, 2);
      assert.equal(seen().depth, 2);
    },
  );
});

void test("a selector may return fewer docids than requested, or none", async () => {
  let requests = 0;
  await withWorker(
    () => {
      requests += 1;
      return { payload: { docids: [], selection: true, usage: { calls: 3 } } };
    },
    async (url) => {
      const client = new RerankWorkerClient({ workerUrl: url, depth: 100, retryBaseDelayMs: 5 });
      const out = await client.rerank("q1", "q", CANDIDATES, 2, {});
      assert.deepEqual(out.docids, []);
      assert.equal(out.selection, true);
      assert.equal(out.failed, false);
      assert.equal(requests, 1, "an empty selection is an answer, not a failure to retry");
    },
  );
});

void test("an empty list from a ranking worker is a failure", async () => {
  let requests = 0;
  await withWorker(
    () => {
      requests += 1;
      return { payload: { docids: [], usage: {} } };
    },
    async (url) => {
      const client = new RerankWorkerClient({
        workerUrl: url,
        depth: 100,
        retryAttempts: 2,
        retryBaseDelayMs: 5,
      });
      await assert.rejects(
        client.rerank("q1", "q", CANDIDATES, 2, {}),
        (error: unknown) => error instanceof PiSearchRerankError && /no docids/.test(error.message),
      );
      assert.equal(requests, 2);
    },
  );
});
