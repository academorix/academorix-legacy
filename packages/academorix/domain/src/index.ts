/*
 * @academorix/domain — the root re-exports the seven group barrels (ACA-385). New code may import a
 * group (`@academorix/domain/care`) to say which part of the domain it needs; the root stays whole.
 */
export * from "./groups/core";
export * from "./groups/academy";
export * from "./groups/coaching";
export * from "./groups/care";
export * from "./groups/money";
export * from "./groups/comms";
export * from "./groups/insights";
