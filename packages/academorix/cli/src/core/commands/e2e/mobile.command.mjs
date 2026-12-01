// Academorix file contract:
// Purpose: `academorix e2e mobile`: e2e mobile (was root script e2e:mobile).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "#core/functions/define-command.function.mjs";
import { runSteps } from "#core/functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      shell:
        "maestro --device ${MAESTRO_DEVICE:-BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1} test apps/academorix/mobile/__tests__/maestro",
    },
  ],
};

export default defineCommand({
  group: "e2e",
  name: "mobile",
  summary: "e2e mobile (was root script e2e:mobile)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
