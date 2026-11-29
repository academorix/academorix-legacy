import { useOversightRead, useOversightWrite } from "./hooks";

/*
 * The inspector's quick note. A saved note changes what waits in the outbox, so the field
 * reads of the inspector app (`inspections`) are asked again.
 */

/** The visits a note can go on and the caller's notes. Off for an official who makes no visits. */
export const useQuickNotes = (enabled = true) =>
  useOversightRead("inspections", "getQuickNotes", undefined, { enabled });

export const useSaveQuickNote = () => useOversightWrite("saveQuickNote", ["inspections"]);
