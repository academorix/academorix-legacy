# Product move: dry run on the platform foundations branch (17 Nov 2026)

Lead's queue, third refill, step 4: a dry run of `tools/scripts/product-move.mjs` against today's base, with the report of
what it would move, so the move window starts from a checked plan. Read only: the script was copied from
`chore/product-boundaries-2026-11-17` (head `c424684ca`) into a scratch folder and pointed at this worktree with
`--root`; it writes no file in the tree it plans and refuses `--apply` until the owner answers the final product list.

```
node tools/scripts/product-move.mjs --root /work/worktrees/platform-foundations --list <scratch>/moves.txt
```

Branch head at the run: `2567c6518` (claude/platform-foundations-c7c5a4).

## Result

| | |
| --- | --- |
| Units that move whole | 11, all `todo` (none already moved, none partial) |
| File moves | 814 |
| Import statements to rewrite | 197, in 90 files |
| Imports unresolved after the move | 0 |
| Conflicts (a target that exists with other content) | 0 |
| Slices left in place (files of carved units; moved by hand or by the member-standard engine) | 2,898 |

The units that move whole:

| From | To | Product | Files |
| --- | --- | --- | --- |
| services/academy/competition | services/competitions/competition | competitions | 34 |
| services/academy/facilities | services/venue/facilities | venue | 57 (65 lines in the move list, the per-action files included) |
| services/academy/front-desk | services/desk/front-desk | desk | 55 |
| services/coaching/studio | services/studio/studio | studio | 53 |
| services/coaching/studio-sync | services/studio/studio-sync | studio | 10 |
| services/coaching/video-analysis | services/vision/video-analysis | vision | 77 |
| services/comms/community | services/community/community | community | 81 |
| services/comms/site-sync | services/sites/site-sync | sites | 9 |
| services/platform/person-registry | services/id/person-registry | id | 24 |
| packages/academorix/oversight-api | packages/oversight/api | oversight | 340 |
| packages/academorix/venue | packages/venue/venue | venue | 46 |

Carves that touch this lane's work: `services/platform/notifications` (25 files and 4 tables to academorix, 3 files to
competitions; not scriptable, a database move), `services/academy/structure` (7 files and 4 tables to the platform; not
scriptable). Calendar-sync and activity do not move.

## What this lane's tools need after the move

Nothing breaks silently: each tool either finds the moved files by content or fails loudly (the floors and guards of
`b1ac47658`, `c27a80540`, `c77740066`, `3ecbbddef`). The follow-ups, in order, right after the window:

1. `node tools/scripts/api-inventory.mjs` then `pnpm api:catalogue` (the catalogue refuses to write before the inventory
   is regenerated), then every generator in the order of `docs/runbooks/platform-generators.md`.
2. `node tools/scripts/gen-service.mjs --all --check`: a declared service is addressed by its folder
   (`academy/facilities` becomes `venue/facilities`); the declaration's `name` stays `facilities`, so the Encore
   client keeps its names. Confirm with `cd services && node scripts/gen-client.mjs --check`.
3. `tools/scripts/data/product-areas.json` (the interim map of the product-boundaries check): its rows for
   `services/academy/facilities`, `services/coaching/video-analysis`, `packages/academorix/oversight-api` and
   `packages/academorix/venue` become dead once those folders move; the folder convention (`services/<product>/`,
   `packages/<product>/`) owns them instead. Drop the rows and rewrite the crossings baseline
   (`pnpm product-boundaries:write-baseline`), since its paths change.
4. `docs/privacy/field-classes.json` keys services by folder: regenerate (`pnpm privacy:field-classes`); the floor of 39
   services with entities still holds.
5. `pnpm repo:check:test` and `pnpm gen:contract-part:test`: some tests name service paths of today's tree (the
   catalogue's committed-declarations test, the field-classes floor); rerun them and update paths only.

## Not checked here

The member-standard step 3 (`move-unit.mjs`, the src/modules shape per unit) and the carves by table: the dry run lists
them, it does not plan their file-level moves.
