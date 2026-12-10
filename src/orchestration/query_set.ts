import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { RerankCliFlag } from "../pi-search/rerank/config";
import {
  buildBenchmarkQuerySetLaunchEnv,
  buildRunPiBenchmarkCommand,
  parseInteger,
  printBenchmarkQuerySetLaunchPlan,
  readEnv,
  resolveBenchmarkQuerySetLaunchPlan,
  type BenchmarkQuerySetLaunchArgs,
} from "./benchmark_query_set_launch";
import {
  getDefaultBenchmarkId,
  listBenchmarkCatalog,
  listBenchmarks,
} from "../benchmarks/registry";
import { printCommandJson } from "../wrappers/downstream_tool_wrappers";
import { runInheritedCommandSync } from "../runtime/process";

type Args = BenchmarkQuerySetLaunchArgs & {
  dryRun: boolean;
};

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function parseArgs(argv: string[]): Args {
  const args: Args = { dryRun: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    switch (arg) {
      case "--benchmark":
        if (!next) throw new Error(`${arg} requires a value`);
        args.benchmarkId = next;
        index += 1;
        break;
      case "--querySet":
      case "--query-set":
        if (!next) throw new Error(`${arg} requires a value`);
        args.querySetId = next;
        index += 1;
        break;
      case "--model":
        if (!next) throw new Error(`${arg} requires a value`);
        args.model = next;
        index += 1;
        break;
      case "--promptVariant":
      case "--prompt-variant":
        if (!next) throw new Error(`${arg} requires a value`);
        args.promptVariant = next;
        index += 1;
        break;
      case "--outputMode":
      case "--output-mode":
        if (!next) throw new Error(`${arg} requires a value`);
        args.outputMode = next;
        index += 1;
        break;
      case "--toolInterface":
      case "--tool-interface":
        if (!next) throw new Error(`${arg} requires a value`);
        args.toolInterface = next;
        index += 1;
        break;
      case "--rankedListDepth":
      case "--ranked-list-depth":
        if (!next) throw new Error(`${arg} requires a value`);
        args.rankedListDepth = parseInteger(next, "rankedListDepth");
        index += 1;
        break;
      case "--rankedListCount":
      case "--ranked-list-count":
        if (!next) throw new Error(`${arg} requires a value`);
        args.rankedListCount = parseInteger(next, "rankedListCount");
        index += 1;
        break;
      case "--outputDir":
      case "--output-dir":
        if (!next) throw new Error(`${arg} requires a value`);
        args.outputDir = next;
        index += 1;
        break;
      case "--timeoutSeconds":
      case "--timeout-seconds":
        if (!next) throw new Error(`${arg} requires a value`);
        args.timeoutSeconds = parseInteger(next, "timeoutSeconds");
        index += 1;
        break;
      case "--thinking":
        if (!next) throw new Error(`${arg} requires a value`);
        args.thinking = next;
        index += 1;
        break;
      case "--pi":
        if (!next) throw new Error(`${arg} requires a value`);
        args.piBin = next;
        index += 1;
        break;
      case "--extension":
        if (!next) throw new Error(`${arg} requires a value`);
        args.extensionPath = next;
        index += 1;
        break;
      case "--query":
      case "--queryFile":
      case "--query-file":
        if (!next) throw new Error(`${arg} requires a value`);
        args.queryPath = next;
        index += 1;
        break;
      case "--qrels":
        if (!next) throw new Error(`${arg} requires a value`);
        args.qrelsPath = next;
        index += 1;
        break;
      case "--indexPath":
      case "--index-path":
        if (!next) throw new Error(`${arg} requires a value`);
        args.indexPath = next;
        index += 1;
        break;
      case "--supplied-doc-bundle":
        if (!next) throw new Error(`${arg} requires a value`);
        args.suppliedDocBundlePath = next;
        index += 1;
        break;
      case "--dryRun":
      case "--dry-run":
        args.dryRun = true;
        break;
      case "--rerankWorkerUrl":
      case "--rerank-worker-url":
      case "--rerankExtraField":
      case "--rerank-extra-field":
      case "--rerankDepth":
      case "--rerank-depth":
      case "--rerankMaxTraceChars":
      case "--rerank-max-trace-chars":
      case "--rerankTimeoutMs":
      case "--rerank-timeout-ms":
      case "--rerankRetryAttempts":
      case "--rerank-retry-attempts":
      case "--rerankRetryBaseDelayMs":
      case "--rerank-retry-base-delay-ms": {
        if (!next) throw new Error(`${arg} requires a value`);
        const flag = arg
          .slice(2)
          .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()) as RerankCliFlag;
        args.rerankFlags = {
          ...args.rerankFlags,
          [flag]: [...(args.rerankFlags?.[flag] ?? []), next],
        };
        index += 1;
        break;
      }
      case "--help":
      case "-h":
        printHelp();
        process.exit(0);
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return args;
}

function printHelp(): void {
  const catalogLines = listBenchmarkCatalog()
    .map(
      (entry) =>
        `  - ${entry.id}: default query set ${entry.defaultQuerySetId}; query sets ${entry.querySetIds.join(", ")}`,
    )
    .join("\n");
  console.log(`Preferred package entrypoint: npm run run:benchmark:query-set -- [options]
Low-level direct command: npx tsx src/orchestration/query_set.ts [options]

Options:
  --benchmark <id>               Benchmark manifest id (default: ${getDefaultBenchmarkId()}; supported: ${listBenchmarks()
    .map((benchmark) => benchmark.id)
    .join(", ")})
  --query-set <id>               Query set id for the selected benchmark (default: benchmark default query set)
  --model <model>
  --prompt-variant <variant>
  --output-mode <answer|ranked_list|answer+ranked_list>
  --tool-interface <pyserini-rest-2tool|pi-serini-3tool>
  --ranked-list-depth <n>        Max requested ranked-list length (default: 1000)
  --ranked-list-count <n>        Require exactly this many ranked docids
  --output-dir <dir>
  --timeout-seconds <seconds>
  --thinking <level>
  --pi <path>
  --extension <path>
  --query-file <path>            Explicit override; wins over benchmark defaults
  --qrels <path>                 Explicit override; wins over benchmark defaults
  --index-path <path>            Explicit override; wins over benchmark defaults
  --supplied-doc-bundle <path>   JSONL bundle of supplied documents grouped per query
  --rerank-worker-url <url>      Rerank search results through a rank_llm worker (off when unset;
                                 needs --tool-interface pyserini-rest-2tool; see docs/reranking.md)
  --rerank-extra-field <name>    Context the reranker may receive: global_query or reasoning;
                                 repeat for both (default: none, the query alone)
  --rerank-depth <n>             First-stage candidates handed to the reranker (default: 100)
  --rerank-max-trace-chars <n>   Characters of reasoning trace forwarded, head kept (default: 2048)
  --rerank-timeout-ms <ms>       Per-attempt worker timeout (default: 300000)
  --rerank-retry-attempts <n>    Worker attempts before the search fails (default: 4)
  --rerank-retry-base-delay-ms <ms>  First retry delay, doubled per retry (default: 1000)
  --dry-run

Benchmarks:
${catalogLines}

Examples:
  BENCHMARK=msmarco-v1-passage QUERY_SET=dl19 MODEL=openai-codex/gpt-5.4-mini npm run run:benchmark:query-set
  BENCHMARK=benchmark-template QUERY_SET=test MODEL=openai-codex/gpt-5.4-mini npm run run:benchmark:query-set
`);
}

function runLaunchPlan(args: BenchmarkQuerySetLaunchArgs): void {
  const plan = resolveBenchmarkQuerySetLaunchPlan(args);
  const command = buildRunPiBenchmarkCommand(plan);
  runInheritedCommandSync(
    command,
    {
      cwd: REPO_ROOT,
      env: buildBenchmarkQuerySetLaunchEnv(plan),
    },
    "run_pi_benchmark",
  );
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const plan = resolveBenchmarkQuerySetLaunchPlan(args);
  printBenchmarkQuerySetLaunchPlan(plan);
  printCommandJson(buildRunPiBenchmarkCommand(plan));
  if (args.dryRun || readEnv("PI_SERINI_DRY_RUN") === "1") {
    return;
  }
  runLaunchPlan(args);
}

main();
