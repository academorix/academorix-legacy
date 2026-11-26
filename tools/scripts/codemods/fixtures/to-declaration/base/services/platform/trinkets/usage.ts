import { createTrinket, moveTrinket } from "./api";
import { trinketSummary } from "./extras";

/** Code of the same folder that uses endpoints from two files: the codemod re-points these imports. */
export const endpointsInUse = [createTrinket, moveTrinket, trinketSummary];
