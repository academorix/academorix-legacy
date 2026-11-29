# oversight

The backend of Academorix Oversight, the authorities' command centre (ACA-845). Built to the CTO ruling
of 26 Nov: Oversight is its own product group, `services/oversight/`, with this service, `oversight`,
inside (not one of the seven shared groups). The overview and the wall read ONLY a precomputed counts
table, bounded to the official's authority and reach, cached 60 seconds, counts only (never a person).

An authority is a realm, not a tenant (ADR 0057): an official's session is an authority principal with
no tenant, grants or scope. Every table here carries `authority_id` (`aut_…`) under RLS ENABLE + FORCE
on the setting `app.authority_id`, set transaction-locally by `withAuthority` (authority-context.ts).
Nothing reads `app.tenant_id`.

| Endpoint | Method | Path | Auth | Notes |
| --- | --- | --- | --- | --- |
| `getOversightFigures` | GET | `/oversight/figures?scope=` | official (`authority`) | the counts of the overview and the wall, summed over the precomputed cells inside the caller's reach; `scope` (an office or area id) narrows, honoured only inside reach, else `oversight_not_found`; cached 60 s per authority and reach |
| `replaceAuthorityRegister` | POST | `/internal/oversight/register` | internal | the register import job and seeds replace an authority's register whole (at most 5 000 rows), then its figures are worked out at once; a bad row refuses the whole write (`invalid_input`) |
| `runOversightFiguresJob` | POST | `/internal/oversight/figures/run` | internal, cron `oversight-figures` (every hour) | works out every authority's figures, one authority per transaction; a failure is logged by authority id and the rest carry on |

## The figures (figures.ts)

- **Register** (`academy_register`): one row per academy the authority licenses or has licensed: its
  register reference, the offices that licence it, one root-first path per branch area
  (`uae/dubai/south`), its sports, the licence word of the contract (`licensed` · `conditions` ·
  `expiring` · `lapsed` · `paused` · `suspended` · `revoked` · `applicant`), the licence's end, how it
  reports (`academorix` · `portal` · `import`) and the day of its last nightly report.
- **Cells** (`authority_figure_cells`): the job groups academies by their reach signature (offices,
  area paths, sports), so every academy is in exactly one cell and a sum over the cells in reach counts
  it once, however many branches or sports it has.
- **Counts**: academies (all but applicants), licensed (licensed, with conditions or expiring), lapsed,
  paused or suspended, revoked, applicants, expiring within 30 days, reporting through Academorix, and
  late (reporting through Academorix with no report since the day before yesterday).
- **Reach** follows the contract (`@academorix/oversight-api/privacy`): the whole jurisdiction; or the
  offices' academies; or areas granted directly, each with everything under it; a sport list keeps the
  academies with one of those sports (an academy with no sport passes). A scope wider than the grant
  (an area above a granted one) is outside it.

## Not built yet (ACA-845 follow-ups)

The live counters (sessions now, athletes now) and the figures fed by the academies' own figures jobs
(versioned events, suppression at source and at read; BACKEND-BRIEF section 7) wait on the feed
decision; the wall's mood word; the register import job and the register / academies calls of the
contract; audit of authority actions (ADR 0065), files, exports and the Assistant (checklist rows 6 to
18). The parked M1 (visit rules, `land/oversight/hr-13` / `hr-14`) moves onto `withAuthority` here.
