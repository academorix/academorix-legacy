# Product map, boundary check and the one-move script (ACA-1197, PB-1)

Read only unless a flag says otherwise. The placement of every unit (a service, an app, a package, an
infra stack) in a product lives in `tools/scripts/data/product-units.json`; the product list there is
still provisional until the owner answers the final list.

| Script | What it does |
| --- | --- |
| `node tools/scripts/product-map.mjs [--root <dir>]` | Writes `tools/scripts/data/product-map.json`: units, sizes, the product matrix, crossings, shell mounts, split edges, candidate labels and processor calls outside the PaymentProvider seam. Deterministic; commit it after a change (`pnpm product:map`). `--check` exits 1 when the committed map is stale (`pnpm product:map:check`, run by `tools/scripts/full-checks.sh` static checks; regen-after-merge's `product-map` step regenerates it). |
| `node tools/scripts/product-map-report.mjs units \| sizes \| matrix \| candidates \| crossings \| processors \| leaks` | Prints one view of the committed map. |
| `node tools/scripts/repo-check.mjs --only product-boundaries` | The report-only check: unplaced units, a product reaching into another, the platform reaching a product, a processor call outside the seam, and a stale map. Nothing blocks. |
| `node tools/scripts/product-move.mjs` | Dry-run plan of the product move: file moves, import rewrites, carves. `--apply --only <unit>` moves one unit on a clean tree (git mv, specifiers and path strings rewritten, the placement table re-keyed, the services tsconfig paths updated, the touched files formatted). |
| `node tools/scripts/product-carve.mjs <unit>` | Dry-run report of one carve: the tables, endpoints, topics, crons and lane steps that go with it, and whether its database moves. |
| `node tools/scripts/product-keys.mjs` | Writes the runway product keys; refuses until the runway schema has them. |
| `node tools/scripts/product-window.mjs` | The move window as one command: orders the units, moves each with the shared move tool (`tools/scripts/codemods/move.mjs`, its rules and proofs land with the codemods), refreshes the lockfile and makes one commit per unit. |

Tests: `node --test tools/scripts/product-map.test.mjs tools/scripts/lib/product-window.test.mjs`.

A unit that lands on the base after the first placement is reported as `unplaced-unit`: add it to the
placement table and regenerate the map.
