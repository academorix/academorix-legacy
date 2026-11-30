/*
 * @academorix/domain — the root re-exports the seven group barrels (ACA-385). New code may import a
 * group (`@academorix/domain/care`) to say which part of the domain it needs; the root stays whole.
 */
export * from "./core/groups/core";
export * from "./core/groups/academy";
export * from "./core/groups/coaching";
export * from "./core/groups/care";
export * from "./core/groups/money";
export * from "./core/groups/comms";
export * from "./core/groups/insights";
