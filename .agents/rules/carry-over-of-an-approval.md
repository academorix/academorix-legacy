---
title: Carry-over of an approval
description: "When a re-cut piece keeps the verdict of the old one: only when the piece's own patch is identical (patch-id SAME); otherwise it goes back with a range-diff."
always: false
applies_to: []
manual: true
---

# Carry-over of an approval

A verdict belongs to a patch, not to a branch name. When the base moves and a piece is re-cut, the earlier verdict (approved **or** blocked) applies to the new tip **only if the piece's own patch is unchanged**.

1. **Write the map**: one pair per line, `old-ticket[@lower] new-ticket[@lower]`, ticket file names from `/work/state/train/tickets` (with or without `.txt`). `@lower` gives an explicit lower bound when the stack parent is not the previous number.
2. **Run** `python3 /work/state/carry-over.py MAP [OUT_DIR]` (the lead's rule of 18 Nov; the script lives in `/work/state`, the repository keeps no copy).
3. **Read the answer** per pair:
   - **SAME**: the `git patch-id --stable` of the diff from the piece's parent to its tip is equal. The verdict on the old tip applies unchanged to the new tip. The ticket says so and names the old verdict file.
   - **CHANGED**: the patch differs. The script writes the `git range-diff` of the two pieces to `OUT_DIR/<new-ticket>.range-diff`. The piece goes to the reviewer (the lead for a high piece) with that range-diff. It is not approved.
4. The script **never approves anything**. It says whether a verdict may be reused; a person's verdict file is still the only approval.
5. A piece whose parent changed is compared on its **own** patch, not on the whole branch, so a moved base alone does not turn SAME into CHANGED.
6. Never re-cut a piece more than once for a base move: one re-cut at boarding, and rebase the working branch only.
