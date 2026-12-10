import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPiSearchRerankConfigFromFlags,
  formatRerankCliArgs,
  pickRerankCliFlags,
  resolvePiSearchRerankConfig,
} from "../../src/pi-search/rerank/config";

void test("no rerank flags and no env means no reranking", () => {
  assert.equal(resolvePiSearchRerankConfig({}, {}), null);
  assert.equal(
    resolvePiSearchRerankConfig(pickRerankCliFlags({ model: "m", limit: "0" }), {}),
    null,
  );
});

void test("rerank flags build a validated config with numeric fields", () => {
  const config = buildPiSearchRerankConfigFromFlags({
    rerankWorkerUrl: ["http://127.0.0.1:8200"],
    rerankExtraField: ["global_query", "reasoning"],
    rerankDepth: ["100"],
    rerankMaxTraceChars: ["8192"],
  });
  assert.deepEqual(config, {
    workerUrl: "http://127.0.0.1:8200",
    extraFields: ["global_query", "reasoning"],
    depth: 100,
    maxTraceChars: 8192,
  });
});

void test("rerank flags are refused without a worker url, with a bad number, or a bad field", () => {
  const url = { rerankWorkerUrl: ["http://w"] };
  assert.throws(
    () => buildPiSearchRerankConfigFromFlags({ rerankDepth: ["50"] }),
    /--rerank-worker-url/,
  );
  assert.throws(
    () => buildPiSearchRerankConfigFromFlags({ ...url, rerankDepth: ["many"] }),
    /--rerank-depth must be a number/,
  );
  assert.throws(
    () => buildPiSearchRerankConfigFromFlags({ ...url, rerankExtraField: ["full"] }),
    /--rerank-extra-field takes global_query or reasoning; received full/,
  );
  assert.throws(
    () =>
      buildPiSearchRerankConfigFromFlags({ ...url, rerankExtraField: ["reasoning", "reasoning"] }),
    /Invalid --rerank-\* flags/,
  );
  assert.throws(
    () => buildPiSearchRerankConfigFromFlags({ ...url, rerankDepth: ["50", "100"] }),
    /--rerank-depth was given 2 times/,
  );
});

void test("PI_SEARCH_RERANK_CONFIG takes extraFields as a list of field names", () => {
  assert.deepEqual(
    resolvePiSearchRerankConfig(
      {},
      { PI_SEARCH_RERANK_CONFIG: '{"workerUrl":"http://env","extraFields":["reasoning"]}' },
    ),
    { workerUrl: "http://env", extraFields: ["reasoning"] },
  );
  assert.throws(
    () =>
      resolvePiSearchRerankConfig(
        {},
        { PI_SEARCH_RERANK_CONFIG: '{"workerUrl":"http://env","contextMode":"full"}' },
      ),
    /Invalid PI_SEARCH_RERANK_CONFIG/,
  );
});

void test("flags and PI_SEARCH_RERANK_CONFIG are alternatives, not merged", () => {
  const env = { PI_SEARCH_RERANK_CONFIG: '{"workerUrl":"http://env","depth":20}' };
  assert.deepEqual(resolvePiSearchRerankConfig({}, env), { workerUrl: "http://env", depth: 20 });
  assert.throws(
    () => resolvePiSearchRerankConfig({ rerankWorkerUrl: ["http://flag"] }, env),
    /not both/,
  );
});

void test("parsed runner arguments round-trip through the launcher's forwarded flags", () => {
  const flags = pickRerankCliFlags({
    rerankWorkerUrl: "http://w",
    rerankExtraField: ["global_query", "reasoning"],
    outputDir: "runs/x",
  });
  assert.deepEqual(flags, {
    rerankWorkerUrl: ["http://w"],
    rerankExtraField: ["global_query", "reasoning"],
  });
  assert.deepEqual(formatRerankCliArgs(flags), [
    "--rerankWorkerUrl",
    "http://w",
    "--rerankExtraField",
    "global_query",
    "--rerankExtraField",
    "reasoning",
  ]);
});
