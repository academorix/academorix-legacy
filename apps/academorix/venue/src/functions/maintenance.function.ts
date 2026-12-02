/*
 * The maintenance message while the platform is in maintenance ("" = default text), else null. The bootstrap gate
 * sets it from the Bootstrap Config; the API client reads it (`blocked`) and sends only the config calls until the
 * platform is back (spec 042).
 */
let maintenance: string | null = null;

export const maintenanceBlock = (): string | null => maintenance;

export function setMaintenance(status: { state: string; message?: string | null } | null): void {
  maintenance = status?.state === "maintenance" ? (status.message ?? "") : null;
}
