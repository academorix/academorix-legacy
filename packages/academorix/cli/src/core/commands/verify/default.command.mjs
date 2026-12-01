// Academorix file contract:
// Purpose: `academorix verify`: verify (was root script verify; ACA-2999 moved development's extra root checks and the root-scripts guard in).
// Boundary: a thin wrapper that runs the moved tool unchanged (ACA-2841 step 5); written by `academorix structure tools --apply`, replace it with native code when the tool is rewritten.
// Runtime: node
// Governing contract: .generated/structure/tools.json
import { defineCommand } from "../../functions/define-command.function.mjs";
import { runSteps } from "../../functions/run-steps.function.mjs";

const spec = {
  default: [
    {
      argv: ["node", "@repo/packages/academorix/cli/bin/academorix.mjs", "check", "catalog"],
    },
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/bin/academorix.mjs",
        "check",
        "tailwind-variants",
      ],
    },
    {
      argv: ["node", "@repo/packages/academorix/cli/bin/academorix.mjs", "agents", "check"],
    },
    {
      argv: ["node", "@repo/packages/academorix/cli/bin/academorix.mjs", "check", "format"],
    },
    {
      argv: ["node", "@repo/packages/academorix/cli/bin/academorix.mjs", "check", "migrations"],
    },
    {
      argv: ["node", "@repo/packages/academorix/cli/bin/academorix.mjs", "check", "lint-budget"],
    },
    {
      argv: ["node", "@repo/packages/academorix/cli/bin/academorix.mjs", "check", "root-scripts"],
    },
    {
      argv: ["turbo", "run", "lint", "typecheck", "test", "build"],
    },
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/bin/academorix.mjs",
        "check",
        "peripherals-imports",
      ],
    },
    {
      argv: [
        "node",
        "@repo/packages/academorix/cli/bin/academorix.mjs",
        "check",
        "migration-order",
      ],
    },
    {
      argv: ["node", "@repo/packages/academorix/cli/bin/academorix.mjs", "test", "recorder"],
    },
  ],
  variants: {
    "--fast": [
      {
        argv: ["turbo", "run", "typecheck", "test"],
      },
    ],
    "--affected": [
      {
        argv: ["turbo", "run", "lint", "format:check", "typecheck", "test", "build", "--affected"],
      },
    ],
    "--static": [
      {
        argv: ["turbo", "run", "format:check", "lint", "typecheck"],
      },
    ],
  },
};

export default defineCommand({
  group: "verify",
  name: "default",
  summary: "verify (was root script verify)",
  passthrough: true,
  run: ({ repoRoot, rawArgs }) => runSteps(repoRoot, spec, rawArgs),
});
