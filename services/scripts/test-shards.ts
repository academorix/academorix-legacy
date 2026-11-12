// Split the Encore test files over CI shards by measured duration (backend.yml, VITEST_SHARD).
//
// Vitest's own `--shard` cuts the files into equal COUNTS after hashing their paths, so one shard
// drew three 2-3 minute files and ran 16 minutes while another ran 4. This packs the files by the
// durations in test-weights.json instead (longest first, each onto the lightest shard), so every
// shard gets about the same minutes. A file the weights don't know yet counts as the median; a
// weight for a file that no longer exists is ignored. Refresh the weights with
// `node scripts/test-weights.mjs <run id>` (a backend.yml run) when the shards drift apart.
//
// Every shard computes the same packing from the same checkout, so the shards never overlap and
// never miss a file. Plain TypeScript (erasable syntax only): `node scripts/test-shards.ts 24`
// prints the packing.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export type Weights = Record<string, number>;

export function loadWeights(file: string): Weights {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { files?: Weights };
    return parsed.files ?? {};
  } catch {
    return {};
  }
}

function median(values: number[]): number {
  if (values.length === 0) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 1;
}

/**
 * Pack `files` (paths relative to services/, forward slashes) into `count` shards.
 * Returns the files of each shard, index 0 = shard 1.
 */
export function packShards(files: readonly string[], weights: Weights, count: number): string[][] {
  const known = files.map((f) => weights[f]).filter((w): w is number => typeof w === "number");
  const fallback = median(known);
  const weightOf = (f: string): number => weights[f] ?? fallback;
  // Heaviest first; ties by path so every shard sorts the same way.
  const order = [...files].sort(
    (a, b) => weightOf(b) - weightOf(a) || (a < b ? -1 : a > b ? 1 : 0),
  );
  const shards: string[][] = Array.from({ length: count }, () => []);
  const load: number[] = Array.from({ length: count }, () => 0);
  for (const file of order) {
    let lightest = 0;
    for (let i = 1; i < count; i++) if ((load[i] ?? 0) < (load[lightest] ?? 0)) lightest = i;
    shards[lightest]?.push(file);
    load[lightest] = (load[lightest] ?? 0) + weightOf(file);
  }
  return shards;
}

function testFiles(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "encore.gen" || entry.name.startsWith("."))
      continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...testFiles(path.join(dir, entry.name), rel));
    else if (entry.name.endsWith(".test.ts")) out.push(rel);
  }
  return out;
}

// `node scripts/test-shards.ts <count>`: print each shard's estimated minutes and file count.
if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
  const count = Number(process.argv[2] ?? 24);
  const files = testFiles(path.join(import.meta.dirname, "..")).sort();
  const weights = loadWeights(path.join(import.meta.dirname, "test-weights.json"));
  const fallback = median(
    files.map((f) => weights[f]).filter((w): w is number => typeof w === "number"),
  );
  packShards(files, weights, count).forEach((s, i) => {
    const ms = s.reduce((sum, f) => sum + (weights[f] ?? fallback), 0);
    console.log(`shard ${i + 1}/${count}: ${(ms / 60_000).toFixed(1)} min, ${s.length} files`);
  });
}
