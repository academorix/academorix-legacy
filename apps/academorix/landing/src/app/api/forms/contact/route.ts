import { formHandler } from "@/src/functions/forms/handler.function";

/**
 * Public form endpoint (no auth by design): validated, rate-limited, honeypot-guarded. The
 * message is emailed to the team inbox only, never handed to the backend or the CRM.
 */
export const POST = formHandler("contact");
