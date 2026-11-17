/*
 * Workflow runs (BL 14.15): the console's Background processes view.
 *
 * Not generated (F15): every hook here fans out over two services' endpoints (notifications and
 * tenancy each serve their own runs), so none is one registry endpoint. They moved unchanged to
 * `custom/workflows.tsx`; this file keeps the names screens import.
 */

export * from "./custom/workflows";
