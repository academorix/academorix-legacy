// repo-check adapter: `as never` / `as unknown as` / `as any` counts against the baseline (F6).
import {
  compareCasts,
  countFromDisk,
  readBaseline,
} from "#core/scripts/check/cast-baseline.script.mjs";

export async function run({ root }) {
  return compareCasts({ baseline: readBaseline(root), current: countFromDisk(root) });
}
