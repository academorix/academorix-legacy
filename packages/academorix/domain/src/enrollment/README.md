# Enrollment and CRM

The enrollment pipeline as pure rules: leads from website forms, walk-ins and referrals
(`leads.ts`), registration requests (`registrations.ts`), trial bookings (`trials.ts`), per-team
waitlists (`waitlist.ts`) and held-place offers with an acceptance deadline (`offers.ts`). `ids.ts`
declares the module's public ids locally so the shared id table stays untouched. The service and the
fixture adapter enforce these rules.
