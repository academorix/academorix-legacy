# @academorix/venue-geometry — agent rules

- No React here, ever. The console and the phone mount the view through a thin wrapper.
- Never import `./scene` (three.js) from the root export or from a service. The console reaches it only through
  `lazy()` so the first load does not grow (G12).
- A builder may read the model, its options and the painter. It never reads a clock, `Math.random`, the network or
  a file. Run `pnpm test`: the determinism test fails otherwise.
- Sizes come from a named rule set in `kinds.ts` with its source. Never invent a figure; a kind with no rule says
  "set in your rule set".
- A new kind: add it to `KINDS`, give it markings and a builder (or let it draw as a slab), add a size test.
- Changing a builder moves pictures: run `pnpm pictures`, look at `assets/picture/out/report.html`, and only then
  `pnpm pictures:approve`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None | the model holds places (shapes, sizes, names of places), never a person | sample venues are invented |
