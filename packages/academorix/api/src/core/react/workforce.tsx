/*
 * Workforce (ACA-937, R1-113): duty tasks, task templates, opening / closing checklists, the rota's
 * shifts, the overview and hours to pay, for the console's Workforce area; and the duty rota's
 * planning (ACA-2485): shifts created, filled and cancelled, shift templates and their apply, the
 * plan check, open shifts and publish (a write refreshes the rota, the plan check and the overview).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/workforce.ts`, written by
 * `pnpm gen:hooks` from the endpoint registry and `hooks.config.json`. Each write adds its idempotency
 * key and refreshes the reads it declares (tasks, checklists and the overview move together).
 */
export * from "../generated/hooks/workforce";
