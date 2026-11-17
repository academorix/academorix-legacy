# Coach Studio

The Coach Studio board model and its rules: the versioned, zod-validated board JSON in metres on a
surface (`schema.ts`, `surfaces.ts`), formations and the pitch geometry a renderer needs, drawing
helpers, snapping, undo and redo as commands, playback keyframes, the document layer with named
batches and conflict detection, and the AI layer where the model only proposes typed operations and
drafts live outside the shared board (`ai-proposal.ts`, `draft-layer.ts`, `session-draft.ts`). Also
drills, session plans, curricula, lineups, event maps, and the swim set and martial-arts technique
editors that replace the field. Pure.
