# Documents

Documents and e-signature rules: file slots (`files.ts`), the verification queue where staff verify
or reject a record with a reason the family sees (`verification.ts`), expiry reminders at 30, 14 and
7 days and on the day (`reminders.ts`), waivers and consent forms signed with a typed name and a
drawn signature (`signatures.ts`), and the plain-text-plus-small-Markdown template body format
(`template-format.ts`, ADR 0031). Signatures are immutable once given.
