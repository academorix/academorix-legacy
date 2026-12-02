import type { StandardCompareQuery } from "../../contracts/standardcompare";
import { useOversightRead } from "./hooks";

/** Two versions of the pack side by side (read only), asked when the sheet opens. */
export const useCompareStandardPacks = (query: StandardCompareQuery = {}, enabled = true) =>
  useOversightRead("standards", "compareStandardPacks", query, { enabled });
