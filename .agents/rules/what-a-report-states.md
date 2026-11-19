---
title: What a report states
description: "What every report, hand-over and ticket note contains and leaves out: times from the clock, facts from commands, unknown where unknown."
always: false
applies_to: []
manual: true
---

# What a report states

1. **Times** are copied from `date` at the moment of writing, with the zone. Never from memory, never "yesterday evening".
2. **Facts** come from a command or a file read in this session; say which (`git rev-parse`, a count, a path). A number is a number with its source; an estimate says it is an estimate and how it was made.
3. **Unknown** is written `unknown`. A label, an id, a decision number, an account or an owner choice that cannot be read is asked for through the report, never guessed.
4. **What was done, what was not run and why**, in that order. A test that was not run is listed as not run. A step skipped is said to be skipped.
5. **Tips**: every branch is named with its full or short tip and whether it is pushed; every ticket with its set and order.
6. **Waiting items** say who they wait for and the action that unblocks them, in one line each (`BLOCKED`, `PENDING`, `DONE`).
7. **Owed to another lane** goes in its own section; a lane does not widen its scope.
8. **Left out**: secret values and personal data; talk about seats, accounts, sign-in, usage or the server's configuration (the owner's ruling of 18 Nov); opinions about people.
9. **Markdown and documents** are written with the edit tools, not by shell text tools.
10. Short sentences, one fact each. The reader is the lead or the owner and may read it once.
