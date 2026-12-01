# Console branding: verify on staging

Row 3.15 of `cbc6fc6270:docs/history/REMAINING-TASKS.md`. An academy sets its theme (colours, radius, font, logo) and the console paints with it. This page is the by-hand check; the automated one is `apps/academorix/journeys/src/__tests__/console/branding.spec.ts`.

## How it works

- Save: `PATCH /tenancy/theme` (`services/platform/identity/tenancy/src/modules/theme/actions/theme.action.ts`, `checkedTheme`). Needs `settings.tenant.edit` and the `academyBranding` entitlement. `theme: null` resets to the Academorix baseline.
- Refusal: an accent that cannot hold contrast is refused, never moved (`packages/figentra/theming/src/core/accent-gate.ts`). The error carries `details.findings` (code `CONTRAST_UNRESOLVABLE`, the ratio needed and reached).
- Paint: `apps/academorix/console/src/components/theme/theme.tsx` (`applyTheme`) sets CSS variables and `data-academy-*` attributes on the root element. `clearAcademyBrand` resets them at sign-out.
- Status colours (`--danger`, `--success`, `--warning`) never follow the academy.

## Steps

1. Sign in on staging as an academy owner. Open Settings, Branding.
2. Note the root tokens. In the browser console run `getComputedStyle(document.documentElement).getPropertyValue("--accent")` and the same for `--danger`, `--success`, `--warning`.
3. Set a passing accent such as `#1f6feb` and save. Reload. Look for: `--accent` changed, buttons, links and the active rail item use the new colour, the three status tokens are unchanged, light and dark both read well. The academy's default mode is dark (the Academorix baseline), so the console opens in dark after the save unless the person chose light.
4. Try a failing accent such as `#facc15`. Look for: a visible refusal that names the contrast reason, the saved theme unchanged after reload.
5. Check the other surfaces: the mobile app after its next theme fetch, and an email that uses the academy brand (for example an invitation). Colour and logo should match.
6. Sign out. On the sign-in page the accent is back to the Academorix lime and `data-theme-hash` is absent from the root element. A workspace host (`<slug>.academorix.com`) or custom domain keeps its public brand by design.
7. Open Ops (operator console). It stays lime whatever the academy set.

## Reset

Branding, Reset to Academorix defaults (or `PATCH /tenancy/theme` with `{"theme": null}` and an `Idempotency-Key` header). Reload to confirm the lime baseline.

## Automated check

`apps/academorix/journeys/src/__tests__/console/branding.spec.ts` covers a passing accent, a refused accent, and the sign-out clear; Ops is by hand only (no fixture).

```bash
pnpm --filter @academorix/journeys exec playwright test console/branding.spec.ts
```
