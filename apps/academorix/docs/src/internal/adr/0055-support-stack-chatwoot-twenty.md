# 0055 — Support stack: Chatwoot and Twenty, no Intercom

- Status: Accepted (owner, "remove Intercom", 15 Nov 2026). The removal is the build lane's branch
  `chore/intercom-out-2026-11-16`
- Date: 2026-11-16
- Deciders: the owner
- Supersedes: ADR 0044 (the support part: Intercom as an option beside Chatwoot); spec 046 (its Intercom parts)
- Sources: `STACKRA-DECISION-2026-11-15.md` 5.5

## Decision

1. **Support chat is Chatwoot,** self-hosted at `support.academorix.com` (UAE). **Sales is Twenty** at
   `crm.academorix.com`. Intercom is not used.
2. **What goes** (read on `build/integrate-2026-11-15` at `f2180b7ae`; the build lane's branch is the authority):
   - service: `services/platform/support/intercom.ts`, the Intercom parts of `settings.ts`, `settings-read.ts`,
     `secrets.ts`, `wire.ts`, `README.md`, `AGENTS.md` of the support service, the `support.intercomIdentity`
     endpoint, and the Intercom mention in `services/platform/config/sentinel.ts`;
   - client: `packages/academorix/api/src/support.ts`, `src/http/routes-support.ts`, `src/react/support.tsx`
     (Intercom parts) and the regenerated clients;
   - console: `apps/console/src/lib/intercom.ts`, `intercom-policy.ts`, the Intercom branch of
     `support-chat.ts` and `components/dashboard/shell.tsx`;
   - mobile: the Intercom plugin and package in `apps/mobile/app.config.ts` and `package.json`;
   - strings: the Intercom keys in `packages/figentra/i18n/locales/*.json`.
3. **Settings and secret retired:** `support.chat.provider` keeps `none` and `chatwoot` only; the secret
   `IntercomIdentitySecret` is removed by the owner in Infisical after the code is gone.
4. **The action catalogue leaves Intercom rows out** until the code is gone (`isExcluded` in
   `tools/scripts/action-catalogue.mjs`).

## Consequences

- The AGENTS.md PII row "Support access" loses its Intercom sentence in the same pull request as the code.
