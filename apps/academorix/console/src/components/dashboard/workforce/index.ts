/*
 * Workforce (ACA-937, R1-113): the Operations add-on screens — the overview with hours to pay,
 * the duty rota planner, open shifts and shift templates (ACA-2485), tasks today, opening and
 * closing checklists, task templates. Routes are wired in app/router.tsx
 * under /workforce, behind the `workforce` module flag and the `workforce.view` / `workforce.manage`
 * console area.
 */
export { WorkforceChecklistsView } from "./checklists-view";
export { WorkforceOpenShiftsView } from "./open-shifts-view";
export { WorkforceOverviewView } from "./overview-view";
export { WorkforceRotaTemplatesView } from "./rota-templates-view";
export { WorkforceRotaView } from "./rota-view";
export { WorkforceTasksView } from "./tasks-view";
export { WorkforceTemplatesView } from "./templates-view";
