# @academorix/logic

The shared logic without UI. Every app wrote small pieces of it for itself (the front-end sweep of
17 Nov 2026, piece 4); this package is the one home. Plain TypeScript in `./model`; `./react` and
`./native` adapters arrive only where a store or a hook is needed.

## Public surface

| Entry                     | What it gives                                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `@academorix/logic`       | Everything in `./model`                                                                                        |
| `@academorix/logic/react` | `useDebounced`, `useMediaQuery`, `useReducedMotion`, `prefersReducedMotion`, `useInView`, `useCopy`, `copyText`, `useNow`, `webStorageBackend`, `createWebSafeStore` |
| `@academorix/logic/native` | `asyncStorageBackend(AsyncStorage)`, `secureStoreBackend(SecureStore)` (the modules are passed in; no dependency on them) |
| `@academorix/logic/model` | `statusTone(kind, value)`, `statusTones(kind)`, `toWebTone`, `fromWebTone`, `STATUS_TONE_DRIFT`, `initialsOf`, `humanId`, `capitalise`, `firstNameOnly`, `parseMinor`, `minorToInput`, `sumByCurrency`, `formatTotals`, `pad2`, `localIsoDate`, `todayIn`, `hhmmToMinutes`, `minutesToHhmm`, the domain's day maths re-exported (`daysBetween`, `addDays`, `localDateOf`, `utcToLocal` ...), `isEmail`, `isPhone`, `PHONE`, `createSafeStore`, `createAsyncSafeStore`, `memoryBackend`, `allowed`, `allAllowed`, `writeFailureOf`, `needsReload`, `isStepUpFailure`, `knownFields` |

## Status tones

`statusTone("invoice", "paid")` answers `success`. A tone is a meaning; the console maps it with
`toWebTone` (HeroUI `Chip` colour), the phone app's pill takes the word as it is. Words and icons
stay in each app. A status the table does not know answers `neutral`.

`STATUS_TONE_DRIFT` lists the nine statuses where the console and the phone app showed different
tones before the table existed (for example an issued invoice: accent against warning). The table
holds one value for each; an app adopts those entries only after the Build Box decides.

## Initials and words from ids

- `initialsOf(name)`: the one shared rule, defined here (no UI import, so the backend can reach it; `@academorix/ui/names` re-exports it
  for the screens). First and last
  word, letters only, never the Arabic article "ال"; "?" for a name with no letter). Only for a tile
  that is not one person (a team, a branch, an academy); a person gets `PersonAvatar`.
- `humanId("own_domain")` → "Own domain" (camelCase, `_`, `-` and `.` read as words; English only,
  always behind a catalog key).
- `firstNameOnly` is the domain's own function, re-exported.

## Amounts, days and patterns

- `parseMinor("12.50", "AED")` → 1250: typed text to integer minor units, strings and integers only,
  digits of any script. A thousands mark is never read as a decimal: repeated marks are thousands
  (`"1,250,000"` is the same amount as `"1250000"` in every currency); with both `.` and `,` the last
  is the decimal mark; one `,` with one or two digits after is a decimal mark; `"1,500"` is thousands
  for a two-decimal currency and refused for BHD, KWD, OMR and JOD (1.5 or 1500?). Anything badly
  grouped or ambiguous is `null`, never a guess. (Moved from the phone app, which read `"1,500"` BHD
  as 1.5 and accepted `"1,5,0"`; it had no test.)
- `sumByCurrency` never adds across currencies; `formatTotals` shows the sums through `formatMoney`.
- `todayIn(zone)` is the academy's day. `toISOString().slice(0, 10)` is the UTC day and is yesterday
  after 20:00 in the Gulf: use `todayIn`.
- `isEmail`, `PHONE` and `isPhone` are the domain's athlete-draft patterns; an app declares none of its own.

## Safe storage

`createSafeStore(backend, { prefix })` never throws: `get(key, { fallback, validate })` answers the
fallback when nothing is stored, the JSON is broken, the validator refuses or storage throws; `set` and
`remove` answer `false`. Web: `createWebSafeStore("local" | "session")`. `clear()` removes every key under the store's prefix (for sign-out; false without a prefix or where the backend cannot list its keys, as the secure store). Phone:
`createAsyncSafeStore(asyncStorageBackend(AsyncStorage))`. Keep a session token in the secure store, not here.

## Allowed

`allowed(can, reason)` is the one `{ can, reason }` shape a screen uses to disable an action and say why.
`can` still comes from the server's answer or the app's role matrix (rule 5), never from here.

## Refused writes

`writeFailureOf(error)` reads an `ApiError` by its shape into one kind (`step_up`, `second_factor`,
`not_available`, `stale`, `person`, `fields`, `refused`, `permission`, `limited`, `offline`, `other`; a
cancelled call is `null`). It is Oversight's reading, lifted as the shared one. **`aborted` means
reload**: the record changed since it was read and nothing was written, so a screen says so and offers to
load it again (`needsReload`); it never retries by itself. Toasts, banners and form errors keep their own
words and start from this kind. The 15 per-app copies adopt it after the move window.

## Known limits

Read these before adopting a piece; each is on purpose, tested, and listed so nobody is surprised.

- **A trailing mark is an empty decimal part.** `parseMinor("5.", "AED")` and `parseMinor("5,", "AED")` read 5.00 (500 minor units), as a person typing "5." means; they are not refused.
- **Zero-decimal currencies follow the domain's `currencyExponent` rule, unchanged.** It knows two- and three-decimal currencies only (three for BHD, KWD, OMR and JOD, two for everything else), so a zero-decimal currency such as JPY is read and printed with two decimals. The domain owns that rule; this package does not override it.
- **`clear()` wipes stored keys and is meant for sign-out.** It removes every key under the store's prefix (false without a prefix, or where the backend cannot list its keys). The first app that uses it is checked for exactly that: called only when the person signs out, on a prefix that holds nothing they expect to keep.
- **`get()` without `validate` trusts the parsed JSON.** A stored value of the wrong shape (an old version, a hand edit) comes back typed as `T`. Pass `validate` for anything a screen relies on; without it, only a missing or broken value gives the fallback.
- **Amounts are safe integers.** `minorToInput` throws a `RangeError` for NaN, Infinity, a fraction or a number past `MAX_SAFE_INTEGER`, and `sumByCurrency` (so `formatTotals`) throws when a running total leaves the safe range: a loud failure instead of a wrong amount.

## Adding to it

Read `AGENTS.md` first. Each piece comes with its own test; an app adopts a piece with the same
output as the copy it replaces.
