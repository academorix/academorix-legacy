# Product map, boundary check and the one-move script (ACA-1197, PB-1)

Read only unless a flag says otherwise. The placement of every unit (a service, an app, a package, an
infra stack) in a product lives in `packages/academorix/cli/src/config/structure/product-units.json`; the product list there is
still provisional until the owner answers the final list.

| Script | What it does |
| --- | --- |
| `pnpm academorix structure product-map [--root <dir>]` | Writes `.generated/product-map.json`: units, sizes, the product matrix, crossings, shell mounts, split edges, candidate labels and processor calls outside the PaymentProvider seam. Deterministic; commit it after a change. |
| `pnpm academorix structure product-map-report units \| sizes \| matrix \| candidates \| crossings \| processors \| leaks` | Prints one view of the committed map. |
| `pnpm academorix check repo --only product-boundaries` | The report-only check: unplaced units, a product reaching into another, the platform reaching a product, a processor call outside the seam, and a stale map. Nothing blocks. |
| `pnpm academorix structure product-move` | Dry-run plan of the product move: file moves, import rewrites, carves. `--apply --only <unit>` moves one unit on a clean tree (git mv, specifiers and path strings rewritten, the placement table re-keyed, the services tsconfig paths updated, the touched files formatted). |
| `pnpm academorix structure product-carve <unit>` | Dry-run report of one carve: the tables, endpoints, topics, crons and lane steps that go with it, and whether its database moves. |
| `pnpm academorix gen product-keys` | Writes the runway product keys; refuses until the runway schema has them. |
| `pnpm academorix structure product-window` | The move window as one command: orders the units, moves each with the shared move tool (`packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs`, its rules and proofs land with the codemods), refreshes the lockfile and makes one commit per unit. |

Tests: `node --test packages/academorix/cli/__tests__/structure/product-map.test.mjs packages/academorix/cli/__tests__/structure/product-window.test.mjs`.

A unit that lands on the base after the first placement is reported as `unplaced-unit`: add it to the
placement table and regenerate the map.
