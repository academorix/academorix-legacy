# @academorix/cli

The `academorix` command line. One registry for every repo tool.

```bash
pnpm academorix help                      # all groups
pnpm academorix structure check --json    # the layout report
pnpm academorix meta list                 # the registry as JSON
```

## Layout

```
bin/academorix.mjs                 the executable (no logic)
src/core/commands/<group>/<name>.command.mjs   one command per file; src/core/commands/index.mjs is the table
src/core/                          runner, registry, argument parsing, plan/apply protocol
src/contracts/  src/config/  src/testing/
__tests__/                         mirrors src/
```

## Structure commands

`academorix structure <area> --plan | --apply | --check` (see `AGENTS.md`). The plan is committed under
`.generated/structure/` so the owner reviews it before it is applied.
