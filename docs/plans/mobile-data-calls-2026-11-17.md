# Mobile: hand-written data calls and the accessibility and dark-mode checks (17 Nov 2026)

Result of steps 3 to 5 of the lead's queue for the mobile lane. Nothing here changed code.

## Data calls: where no generated hook exists

A scan of `apps/mobile/app`, `components` and `lib` for `useQuery`, `useMutation`, `useInfiniteQuery`, `useApi` and direct
client calls found no screen that calls the platform API by hand where a generated hook (`@academorix/api/react`) exists.
The only hand-written data access is the identity client (`lib/identity`, Better Auth), which has no generated hook layer.
These are the calls, so the build lane can decide whether the identity package should get hooks:

| Call | Where | Used for |
| --- | --- | --- |
| `identity.listPasskeys`, `registerPasskey` | `lib/security.ts`, `app/security/add-passkey.tsx`, `passkeys.tsx` | passkey list and add (wrapped in `usePasskeys`) |
| `identity.listSessions` | `lib/security.ts` (`useSessions`) | the signed-in devices list (added in the revamp) |
| `identity.revokeSession`, `revokeOtherSessions` | `components/security/device-list.tsx` | sign out one or all other devices (added in the revamp; called directly, not through a hook) |
| `identity.enrollTwoFactor`, `confirmTwoFactor`, `disableTwoFactor`, `regenerateBackupCodes` | `app/security/two-factor.tsx` | two-step verification |
| `identity.handover` | `app/security/identity-checks.tsx` | identity checks hand-over |
| `identity.lookup`, `requestMagicLink`, `verifyMagicLink`, `signInPasskey`, `signInSocial` | `app/sign-in.tsx`, `app/magic-link.tsx` | sign-in methods |
| `identity.requestPhoneCode`, `verifyPhoneCode`, `attachPhone` | `app/phone-sign-in.tsx`, `components/onboarding/attach-phone.tsx` | phone sign-in and attach |
| `identity.session`, `signInPassword`, `verify`, `signOut`, `switchTenant` | `lib/session.tsx`, `lib/session-reset.ts`, `lib/tenancy.tsx`, `lib/deep-link-runtime.tsx` | the session itself and tenant switching |
| `identity.uaePass` | `lib/uae-pass.ts` | UAE PASS (no screen importer; ADR 0011 says app-to-app sign-in) |
| `identity.intercomUserJwt`, `identifier`, `attributes`, `appId` | `lib/support-chat*.ts` | the support chat identity |

Not an issue: the Encore-backed reads and writes all go through `use*` hooks from `@academorix/api/react`; the review passes
found no fetch, no fixtures and no direct client calls on screens.

## Accessibility (queue step 3)

- `check-a11y-pressables` passes (635 files). A scan of the 414 `.tsx` files this lane added or changed found no pressable
  with a fixed size under 44 pt and no hit area (the 28 pt chips carry `hitSlop` to 44), and every `Switch`, `Checkbox` and
  `NumberStepper` button carries a label (directly, or through its parent field).
- Colour never the only signal: reviewed per screen in the platform-reviewer passes (every status has a word and an icon).
- Not checked here: VoiceOver and TalkBack reading order, Dynamic Type at the largest sizes, Reduce Motion in practice. They
  are device checks (see the board comparison checklist, section 4).

## Dark mode (queue step 4)

- The design boards are not on the build box, so a comparison against them is for the Mac (checklist: `mobile-board-comparison-checklist-2026-11-17.md`).
- By code: no screen writes a fixed colour. The only fixed light or dark colours in the touched files are intentional:
  white tiles under QR codes (a scanner needs them), black washes with white text on top of pictures and clips, the
  always-dark immersive feed and story screens, and the red live chip.

## Chart files and the Pro pin (queue step 1)

`heroui-native-pro` is pinned to `1.0.0-beta.11` in the pnpm catalog on this branch (`pnpm-workspace.yaml`), the same value
green-base carries, and the lockfile resolves it. With it installed, the whole of `apps/mobile` typechecks with 0 errors,
including `components/viz` and the two chart files (`trend-chart.tsx`, `splits-chart.tsx`); nothing to change. The branch
is still on the older base (pnpm 10, React Native 0.86); green-base's type fixes for the newer base (RN 0.88 types, Skia 2)
come with the merge onto the new base, not from this branch.
