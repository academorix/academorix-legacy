# Spec 058 — Owner decisions

Task E.1. Answered by the owner on 2026-10-18: **accept all five recommended defaults** in `brief.md` section 12. Every policy value stays an academy setting; these are the defaults.

| # | Question | Decision |
|---|---|---|
| 1 | Monthly entitlement: calendar month or rolling | Both supported per plan (`cycle_anchor`); default calendar month. Mid-month start prorated. |
| 2 | Reservation and expiry timing | Reserve on booking; unconfirmed reservations expire at session end; no register within 24 h goes to the exceptions queue. |
| 3 | Funding priority and parent override | Allowance, then earliest-expiring eligible lot, then authorized PAYG. Parent override only when the academy enables it (default off). |
| 4 | Cancellation, no-show, expiry, taxes | 24 h window; late cancel and no-show forfeit the reserved unit; credit expiry 90 days; taxes follow the business entity's VAT regime; consumer protection reviewed per market before launch there. |
| 5 | Gateway, numbering, currencies, exports | Stripe via Academorix Pay; invoice numbering as exists; entity currency (BHD and OMR three minor digits, task E.6); CSV exports and payout reconciliation. |

**Revenue recognition default:** on consumption (academy setting).
