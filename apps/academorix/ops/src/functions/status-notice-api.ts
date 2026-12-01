import { stepUpFetch } from "@academorix/api/http";
import { useMutation } from "@tanstack/react-query";

import { stepUpOptions } from "./backend.function";
import type { NoticeRequest } from "./status-notice";

/*
 * Ops > Status email (ACA-2938), the page's two calls: preview and send, through this app's `/api`
 * proxy to the support service (`POST /support/operator/status-notice/*`). Called with the same
 * step-up transport as every write (`stepUpOptions`): a send refused for want of a fresh second
 * factor opens "Confirm it's you", then the SAME request (same Idempotency-Key) goes once more.
 * Not through the generated client yet: these two endpoints join it at the train's generation step
 * (AGENTS.md rule 3, exception, as Maintenance). Nothing is cached: each preview is asked fresh.
 */

const BASE = "/api/support/operator/status-notice";

const send = stepUpFetch((url, init) => fetch(url, init), stepUpOptions);

export interface NoticePreview {
  subject: { en: string; ar: string };
  text: { en: string; ar: string };
  academies: number;
  alreadySent: boolean;
  previewToken: string;
}

export interface NoticeSent {
  academies: number;
  recipients: number;
  sent: number;
  failed: number;
  skipped: number;
  sentAt: string;
}

/** The API's refusal, with its stable code as the message (ActionError shows it). */
async function failure(res: Response): Promise<Error> {
  const body = (await res.json().catch(() => null)) as {
    message?: unknown;
    details?: { code?: unknown };
  } | null;
  const code = body?.details?.code ?? body?.message;
  return new Error(typeof code === "string" && code ? code : `HTTP ${res.status}`);
}

async function post<T>(path: string, body: unknown, idempotencyKey?: string): Promise<T> {
  const res = await send(`${BASE}${path}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

/** The filled texts, the academy count and the token the send must carry. Sends nothing. */
export function usePreviewStatusNotice() {
  return useMutation({
    mutationFn: (req: NoticeRequest) => post<NoticePreview>("/preview", req),
  });
}

/** Send what was previewed. One Idempotency-Key per press. */
export function useSendStatusNotice() {
  return useMutation({
    mutationFn: (
      req: NoticeRequest & { previewToken: string; reason: string; ownerApproval: string },
    ) => post<NoticeSent>("/send", req, crypto.randomUUID()),
  });
}
