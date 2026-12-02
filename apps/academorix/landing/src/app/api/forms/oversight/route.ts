import { formHandler } from "@/src/functions/forms/handler.function";

/**
 * Public form endpoint (no auth by design): validated, rate-limited, honeypot-guarded. The Oversight
 * briefing request is email only: no backend lead, no CRM and no acknowledgement (a person answers it).
 */
export const POST = formHandler("oversight");
