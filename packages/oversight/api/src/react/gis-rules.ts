import { useOversightRead } from "./hooks";

/** The rules a map obeys (layers, aggregation, what is never drawn, exchange). Read only. */
export const useGisRules = () => useOversightRead("map", "getGisRules");
