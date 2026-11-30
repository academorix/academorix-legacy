# KYC / KYB vendor due diligence (backlog 17.2)

Status: questions and scorecard drafted by Claude; **answers, live tests and the contract are the owner's** (send the questions, paste the replies into the "Answer" columns, then fill the scorecard). Plan: `apps/academorix/docs/src/internal/integrations/identity-verification-kyc-kyb.md` (sections 3 and 10, Phase 0). Prices are the public list prices of 2026-10-15 and must be reconfirmed in writing.

Rule for answers: take them **in writing** (email or signed order form), dated. A sales-call statement is not evidence. Never paste API keys or customer data into the thread.

## A. Questions for Didit (send as one email to sales/support)

Contracting entity: Pixility, Inc. (confirm the entity before sending).

| # | Topic | Question | Answer (date, who) |
|---|---|---|---|
| D1 | KYB coverage | Send the current KYB data-point matrix (company existence, status, officers, shareholders, UBOs, filings) for: UAE mainland (DED/economic departments, Ministry of Economy), each free zone we name (DMCC, DIFC, ADGM, DSO, IFZA, Meydan, Sharjah/Ajman zones - confirm list with owner), and KSA (MoC commercial registration). Which are live registry lookups and which are document-only? | |
| D2 | KYB live tests | Will you run, or let us run in sandbox against real registries, lookups for 3 real entities per route (mainland LLC, free-zone company, sole establishment, KSA CR)? Provide the results and the fallback path when the registry has no officers or UBOs. | |
| D3 | Documents | Confirm in writing support for: Emirates ID (front/back, chip/QR if any), GCC national IDs (KSA, Bahrain, Kuwait, Oman, Qatar), UAE residence visa, passports (all countries), driving licences. Any document we should not expect to pass? | |
| D4 | Arabic data | Are names extracted in Arabic and Latin script? How is name matching between scripts handled and reported? | |
| D5 | Liveness | Liveness/anti-spoof standard (ISO 30107-3 / iBeta level), deepfake and injection-attack defences, and published false accept / false reject rates. | |
| D6 | Minors | We never verify children; confirm age-estimation or "age gate" is optional and that no biometrics are collected for a flow where the person is not the verified adult. | |
| D7 | Processing and residency | Default processing and storage region (EU stated). Is in-region (UAE/KSA) processing available, on which plan, and by when? Cross-border transfer mechanism used for UAE/KSA data subjects (PDPL, KSA PDPL)? | |
| D8 | DPA | Send the DPA, subprocessor list with locations, security reports (SOC 2 / ISO 27001 dates and scope), pen-test summary. | |
| D9 | Retention and deletion | Default retention of images, biometrics and extracted data; can we set it to 0/short per workflow; deletion API (per session and per user) and its SLA; proof of deletion. | |
| D10 | Model training | Written confirmation that our end-user data is never used to train models. | |
| D11 | Webhooks | Signature scheme (HMAC, timestamp tolerance), retry schedule, ordering guarantees, replay protection, IP allow-list option, sandbox parity. | |
| D12 | Data we receive | What the result payload contains; can we receive **only** status + reason codes + minimal attributes and never raw images (we store evidence references only)? | |
| D13 | Incidents and SLA | Breach-notification window, uptime SLA, support hours (GST), escalation contact. | |
| D14 | Pricing after 2026-11-01 | Dated quote for: full KYC bundle, KYB workflow ($2.00 listed), company and person AML ($0.20, off by default), linked-person KYC, any registry tier for UAE/KSA, billing of declined/abandoned/retried sessions, minimums, currency (USD/AED), volume tiers at 500 / 5,000 / 50,000 checks a month, the free allowance after the change. | |
| D15 | Review model | Do you offer human review for borderline results, at what price and turnaround? Can our reviewers override and record a decision? | |
| D16 | Exit | Data export on termination, notice period, price-change notice period, uptime of the sandbox. | |

## B. Questions for Veriff (comparison only)

Ask D3-D14 and D16 with Veriff's names. Extra questions:

| # | Question | Answer |
|---|---|---|
| V1 | Does the self-serve plan ($0.80/check, $49 monthly minimum) include Emirates ID and GCC IDs, or does that need an enterprise plan? | |
| V2 | Is there a business verification (KYB) product that covers UAE mainland, free zones and KSA? If not, what do they recommend? | |
| V3 | Processing regions and in-region options; retention minimum. | |

## C. Scorecard

Score each 0-3 (0 fails, 1 weak, 2 acceptable, 3 strong); a **must** at 0 disqualifies the vendor regardless of total. Weights: must = x3, high = x2, normal = x1.

| Criterion | Weight | Didit | Veriff | Sumsub (only if both fail) | Evidence |
|---|---|---|---|---|---|
| Emirates ID + GCC IDs + passports pass live tests | must | | | | D3 / V1 |
| UAE mainland + target free-zone KYB (registry or documented fallback) | must | | n/a unless V2 | | D1, D2 |
| KSA KYB (only if KSA is in launch scope) | must if in scope | | | | D1 |
| DPA, subprocessors, no model training, deletion API | must | | | | D8-D10 |
| Raw images never stored by us; evidence by reference | must | | | | D12 |
| Signed, replay-safe webhooks | must | | | | D11 |
| Liveness / deepfake resistance | high | | | | D5 |
| Arabic name extraction and matching | high | | | | D4 |
| In-region processing option | high | | | | D7 |
| Cost at 500 / 5,000 checks a month after 2026-11-01 | high | | | | D14 |
| Human-review option | normal | | | | D15 |
| Support and SLA in GST hours | normal | | | | D13 |
| Sandbox parity and docs quality | normal | | | | D11 |
| Lock-in / exit terms | normal | | | | D16 |

## D. Cost worksheet (fill after D14)

| Scenario | Checks a month | Didit | Veriff |
|---|---|---|---|
| Pilot: 20 staff KYC + 5 KYB | 25 | | |
| 100 academies, 10 staff each, 1 KYB each | 1,000 KYC + 100 KYB | | |
| Growth: 1,000 academies | 10,000 KYC + 1,000 KYB | | |

List-price check for the pilot row: 20 KYC fall inside Didit's free 500; 5 KYB = $10.00; Veriff = $49 minimum.

## E. Decision record

Fill when done: chosen vendor, date, who signed, contract/DPA location (not in this repo), open conditions. Unblocks 17.3 and 17.7 provider choice; the provider-neutral interfaces in 17.3 do not wait on this.
