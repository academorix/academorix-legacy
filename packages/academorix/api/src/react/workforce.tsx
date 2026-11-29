/*
 * Workforce (ACA-937, R1-113): duty tasks, task templates, opening / closing checklists, the rota's
 * shifts, the overview and hours to pay, for the console's Workforce area.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/workforce.ts`, written by
 * `pnpm gen:hooks` from the endpoint registry and `hooks.config.json`. Each write adds its idempotency
 * key and refreshes the reads it declares (tasks, checklists and the overview move together).
 */
export * from "../generated/hooks/workforce";
