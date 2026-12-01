# Merging: catalogues, package.json and generated files

Goal 1, 18 Nov 2026: 284 of 820 pull request pairs conflicted, almost all on the root `package.json`, the locale
catalogues (`ar.json`, `en.json`, `ru.json`), the generated settings, the API inventory, the Encore client and the
contract clients. None of those is a real conflict. Two tools and one rule make them go away.

## The rule

**Nobody hand-merges a generated file.** When a merge or a rebase touches a generated file, take either side and run
`pnpm academorix merge regen`, then commit what it wrote. A generated file edited by hand (conflict markers resolved,
lines picked from each side) is a bug even when it compiles: the next generator run silently undoes it, and the
checks in CI fail on it.

Generated (never hand-merged; the `generated` merge driver keeps ours):

- `packages/academorix/api/src/core/generated/**`: the Encore client, the contract client, fixtures, hooks, query keys,
  `settings.ts`
- `apps/academorix/journeys/src/__tests__/api/inventory.json`, `apps/academorix/help/src/internal/api/*.json` (actions, events, measures, add-ons)
- `apps/academorix/help/src/internal/specs/oversight-api.openapi.json`, `packages/oversight/api/src/core/http/schemas.generated.json`
- `packages/figentra/i18n/assets/lang/oversight-coverage.json`
- `apps/academorix/help/src/internal/privacy/field-classes.json`, `packages/academorix/domain/src/core/generated/**` (the id types, the guide manifest)

## Setup, once per clone

```bash
pnpm academorix merge drivers
```

It registers two merge drivers in the clone's git config; `.gitattributes` names the files each one handles. Without
the setup git falls back to its own line merge for those files.

- `json-keys` (`packages/academorix/cli/src/core/scripts/merge/json-merge.script.mjs`): every `package.json` and the locale catalogues. A three-way merge by
  key: a key changed on one side takes that side's value, the same change on both sides is kept once, and only a key
  that both sides changed differently (or one deleted and the other changed) is a conflict. Nested objects (the
  `scripts` and dependency maps) merge key by key; arrays are whole values. A key only one side added goes right
  after the key it follows on that side, so a sorted catalogue stays sorted. The output keeps ours' indentation.
- `generated`: keeps ours for a generated file and prints the reminder to run `pnpm academorix merge regen`.

The merge tool also works without git: `pnpm academorix merge drivers base.json ours.json theirs.json -o out.json`
(exit 1 and the key paths on stderr when there is a real conflict).

## After every merge or rebase

```bash
pnpm academorix merge regen          # every generator in order, then every generator check
pnpm academorix merge regen --check  # the checks only (what CI asks)
pnpm academorix merge regen --list   # the steps this branch has
```

Order: the catalog, the id types, settings, the Encore client, the contract client and its parts, hooks, the API
inventory, the action catalogue, the add-on facts, the events catalogue, the measures, the privacy field classes, the
guide anchors, the Oversight spec outputs, the locale coverage (whose check also checks the merged catalogues). A step
runs only when its scripts exist on the branch, so the same command works on every lane branch. It exits 1 when a
generator fails or when a check still differs after its generator ran; commit what it wrote and run it again.

## Trains (the standard, CTO ruling 23 Nov 2026)

A train is built without a worktree merge: each boarding step is `git merge-tree --write-tree <train> <tip>` plus
`git commit-tree <tree> -p <train> -p <tip>`, so every first-parent merge's tree equals the clean merge by
construction. A worktree `git merge` would apply the `generated` (ours) driver and keep the base's generated files
instead. After the last piece, one `pnpm academorix merge regen` commit stages everything the generators wrote; that regen
commit is the source of truth for generated files. GitHub's own pull request merge does not run the ours driver either.

## A real conflict in a catalogue or package.json

`json-merge` lists the key paths (`scripts.verify`, `dependencies.zod`, `setting.locale.dateFormat`). The file holds
ours' value for each; decide each one by hand, then run `pnpm academorix merge regen` (a dependency change also needs
`pnpm install --lockfile-only`; the lockfile is regenerated, never merged by hand either).
