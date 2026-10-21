# UI standards — one look everywhere

Source: [`docs/standards/ui.md`](../../docs/standards/ui.md) (read it in full before any screen, email
or PDF), AGENTS.md rules 6, 7, 11, spec 051 `docs/specs/051-console-canonical-ux-ia/design.md`,
`docs/standards/console-conventions.md`, `docs/standards/console-pr-checklist.md`,
`docs/standards/device-checklist.md`. Those win; this is the short form.

- **One stack per surface:** console/desktop and landing → `@heroui/react` v3 + `@heroui-pro/react`
  (Tailwind v4); mobile → `heroui-native` + `heroui-native-pro` (Uniwind). Look components up with the
  `heroui-pro` / `heroui-native-pro` MCP before using them; never guess an API.
- **Choose in order, stop at the first that fits:** existing platform primitive → HeroUI Pro →
  HeroUI → composition → a new primitive in `components/platform/` (used by ≥ 2 screens, named in the PR).
- Fixed choices: lists `ResourceTable`; create/edit `CreateFlow` + drawers; toasts `notify`; status
  `LifecycleChip` / `EligibilityChip` / `AttentionChip`; empty/error `EmptyState` / `ErrorState`;
  confirm `ConfirmDialog`; dashboards `DashboardStudio`; shortcuts from the one `SHORTCUTS` table.
- **Tokens only** (`bg-surface`, `text-muted`, `bg-accent` …). No hex/rgb/arbitrary colours, no font
  family in a screen, no new icon library, no emoji icons. Logical CSS (`ms-`, `pe-`, `start`/`end`) —
  the console runs RTL.
- Every screen: loading skeleton, empty state, error state with a next step, one primary action,
  keyboard path, accessible name on every pressable, colour never the only signal, light + dark,
  LTR + RTL, phone width, every string in i18n **en, ar and ru** (the i18n test requires `ru`).
- Data from `@academorix/api/react` hooks only; never `fetch`, never fixtures in a screen. Writes via
  `use*` mutations; `ApiError` → toast. Money: integer minor units via `formatMoney`. Sport words via
  `sport(key)` / `terminology()` — no `if (sportKey === "football")`.
- Persona is presentation: trust server flags (`canManage`, `isPayer`, `canEditAttributes`).
- Mobile native feel: native stack large titles, `NativeTabs`, `formSheet`, `expo-haptics` on
  confirmations, `<Screen onRefresh>`; `testID` + `accessibilityLabel` on every pressable (spec 050).
- Special-category data (medical, safeguarding, pickup) is never cached (`gcTime: 0`) and never in
  notifications or analytics.
- A screen that invents its own style is a review **BLOCK** even if it looks good.
