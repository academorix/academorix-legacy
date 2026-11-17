# Walkthroughs

The content model for walkthrough stories (spec 053), data only: each app defines its own catalogue
with `defineStories` (`define.ts`, `model.ts`), so no product value lives here. `select.ts` chooses
which story a person sees, merges the seen records and sets the mobile player's slide time, and
`whats-new.ts` holds the one-sheet-per-release notes, shown once per person and written as message
keys from the release changelog.
