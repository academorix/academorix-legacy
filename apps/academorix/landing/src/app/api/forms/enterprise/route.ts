import { formHandler } from "@/src/functions/forms/handler.function";

/** Public form endpoint (no auth by design): validated, rate-limited, honeypot-guarded. */
export const POST = formHandler("enterprise");
