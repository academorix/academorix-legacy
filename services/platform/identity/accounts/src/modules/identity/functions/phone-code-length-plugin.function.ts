import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";

import { phoneCodeLength } from "../services/phone-verify.service";

/** The phone plugin's code request (Better Auth `phoneNumber`). */
export const PHONE_SEND_OTP_PATH = "/phone-number/send-otp";

/**
 * ACA-721 (ID-D25): the phone challenge carries the code's length, read from the Verify service
 * (verify-code-length.ts; six until a read succeeds), so the apps' code fields follow the service
 * instead of assuming six. Only a successful answer gains the field; an error passes untouched.
 * The answer is the same for every number (known or not), so the length leaks nothing.
 */
export function withCodeLength(returned: unknown, codeLength: number): unknown {
  if (!returned || typeof returned !== "object" || returned instanceof Error) return undefined;
  if (returned instanceof Response) return undefined;
  if ((returned as { status?: unknown }).status !== undefined) return undefined;
  return { ...(returned as Record<string, unknown>), codeLength };
}

export function phoneCodeLengthPlugin(length: () => number = phoneCodeLength) {
  return {
    id: "academorix-phone-code-length",
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === PHONE_SEND_OTP_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const body = withCodeLength(ctx.context.returned, length());
            if (body) return ctx.json(body);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
