import path from "node:path";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { loadWeights, packShards } from "./scripts/test-shards.ts";
import { subscriberMap } from "./scripts/test-subscriptions.ts";

// `--shard=i/n` (CI, VITEST_SHARD) packs the files by measured duration instead of by count, so
// the shards finish together (scripts/test-shards.ts). Without --shard nothing changes.
const weightsFile = path.resolve(import.meta.dirname, "scripts/test-weights.json");
class DurationSequencer extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard;
    if (!shard) return files;
    const root = this.ctx.config.root;
    const rel = (spec: TestSpecification) =>
      path.relative(root, spec.moduleId).split(path.sep).join("/");
    const mine = new Set(
      packShards(files.map(rel), loadWeights(weightsFile), shard.count)[shard.index - 1] ?? [],
    );
    return files.filter((spec) => mine.has(rel(spec)));
  }
}

export default defineConfig({
  resolve: {
    alias: {
      "~encore": path.resolve(import.meta.dirname, "./encore.gen"),
      "#lib": path.resolve(import.meta.dirname, "./platform/service-kit"),
    },
  },
  // Structure Wave D: workspace packages resolve to src/ in tests. No `module` condition: Vitest
  // also hands these to Node as --conditions, and @opentelemetry/semantic-conventions' `module`
  // build (via better-auth) uses directory imports Node can't load.
  ssr: {
    resolve: { conditions: ["academorix-source", "node", "development|production"] },
  },
  test: {
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", "encore.gen/**"],
    fileParallelism: false,
    sequence: { sequencer: DurationSequencer },
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // ACA-2934: under `encore test`, a topic's subscriber modules are imported before its first
    // publish in each test process, and one that fails to register is an offender
    // (scripts/test-subscriptions.ts). Report mode (default) lists offenders in
    // .test-subscriptions-report.json and fails nothing; ACA_2934_SUBSCRIBER_GUARD=fail (the
    // nightly) fails the test. The map is read from the source once, here.
    setupFiles: ["./scripts/test-subscriptions.setup.ts"],
    globalSetup: ["./scripts/test-subscriptions.global.ts"],
    provide: {
      subscriberModules: process.env.ENCORE_RUNTIME_LIB
        ? subscriberMap(import.meta.dirname).byTopic
        : {},
    },
  },
});
