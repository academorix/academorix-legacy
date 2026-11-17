# Generated files

Files written by scripts, never by hand: `id-types.ts` (the strict branded id types, from
`ID_PREFIX` in `ids.ts`, written by `pnpm ids:types`) and `guide-manifest.ts` (the guide anchors,
written by `tools/scripts/guide-anchors-gen.mjs`). Each starts with a header naming its generator.
Change the source and run the generator; a stale file fails the generator's `--check`.
