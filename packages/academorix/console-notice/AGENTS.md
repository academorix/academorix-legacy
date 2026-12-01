# @academorix/console-notice — agent rules

Follow apps/academorix/docs/src/internal/standards/package.md (ADR 0010): logic in `src/core/`, types and constants in `src/contracts/`,
the public surface only in `src/index.ts`. No imports from `services/`, `apps/` or another package's `src/`.

- `src/core/notice.generated.ts` is GENERATED (`pnpm --filter @academorix/console-notice gen`) from
  `packages/academorix/brand/assets/logos/logo-en-dark.svg`, the fills of `symbol-volt.svg` /
  `symbol-graphite.svg` and the `common.consoleNotice.*` keys of `packages/figentra/i18n/assets/lang/*.json`.
  Change the generator, the artwork or the catalogues, never the output; `generator/generate.test.ts` fails on
  drift.
- No words in another language in this package: the warning's words live in the catalogues (en, ar, ru have
  their own; every other language falls back to English). The hiring line is English by decision.
- It is a warning, not a security control. It never throws, never blocks, prints once per page load and only in
  a production build.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| none | — | prints fixed words only: nothing about the visitor, the page or the academy |
