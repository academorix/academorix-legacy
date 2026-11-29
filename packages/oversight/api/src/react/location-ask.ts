import { useOversightWrite } from "./hooks";

/**
 * "Ask for a location": an academy with no branch location is asked to add one. The map's academy
 * rows and the area drawers carry the record (`MapAcademyRow.locationAsk`), so they are read again.
 */
export const useAskForLocation = () =>
  useOversightWrite("askForLocation", ["map", "entities", "academies"]);
