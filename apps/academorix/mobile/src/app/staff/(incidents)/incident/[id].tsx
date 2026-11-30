// Row 15.12 (spec 054 B5): where an `incident_reported_staff` push lands — the shared incident
// screen inside the staff Incidents tab, so the tab bar stays and back returns to the list.
// `useIncident` is `gcTime: 0`, and `/staff/incident/` is a privacy-cover prefix (src/functions/deep-link.function.ts).
export { default } from "@/src/app/safety/incident/[id]";
