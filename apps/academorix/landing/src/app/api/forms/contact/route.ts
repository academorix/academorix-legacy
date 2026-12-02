import { formHandler } from "@/src/functions/forms/handler.function";
import { turnstileStatus, type TurnstileEnv } from "@/src/functions/forms/turnstile.function";

/**
 * Public form endpoint (no auth by design): validated, rate-limited, honeypot-guarded. The
 * message is emailed to the team inbox only, never handed to the backend or the CRM.
 *
 *   GET  /api/forms/contact   `{ turnstileSiteKey? }`: the public Turnstile site key, only while
 *                             the check is on (`CONTACT_TURNSTILE`, ACA-2952 wave 2) and both keys
 *                             are set; `{}` otherwise, and the form renders no widget.
 *   POST /api/forms/contact   the message, with `turnstileToken` while the check is on.
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json(turnstileStatus("contact", process.env as TurnstileEnv), {
    headers: { "Cache-Control": "no-store" },
  });
}

export const POST = formHandler("contact");
