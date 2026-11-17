# Academorix ID

The Academorix ID: one platform-wide identity per person, separate from any academy's athlete record,
so an athlete who trains at two academies or moves can carry their history with the family's consent.
`global-id.ts` holds the id format, the lookup that answers only `{ found }` when the id and the date
of birth both match (a wrong date and an unknown id look the same), the per-caller rate limit and the
lookup log, and the allow-list projection of what a guardian approved to share. Medical and
safeguarding data are not shareable at all. The person registry service runs these rules.
