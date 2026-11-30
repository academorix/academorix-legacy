import { formHandler } from "@/src/functions/forms/handler.function";

/**
 * Public form endpoint (no auth by design): validated, rate-limited, honeypot-guarded. A sign-up
 * (address and list) is emailed to the team inbox only; no list is kept here or in the backend.
 */
export const POST = formHandler("newsletter");
