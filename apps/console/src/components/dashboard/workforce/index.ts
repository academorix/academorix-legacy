/*
 * Workforce (ACA-937, R1-113): the Operations add-on screens — the overview with hours to pay,
 * the duty rota (read-only), tasks today, opening and closing checklists, task templates. Routes are wired in app/router.tsx
 * under /workforce, behind the `workforce` module flag and the `workforce.view` / `workforce.manage`
 * console area.
 */
export { WorkforceChecklistsView } from "./checklists-view";
export { WorkforceOverviewView } from "./overview-view";
export { WorkforceRotaView } from "./rota-view";
export { WorkforceTasksView } from "./tasks-view";
export { WorkforceTemplatesView } from "./templates-view";
