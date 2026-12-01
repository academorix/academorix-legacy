import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type {
  SiteFormEmbed,
  SiteFormKind,
  SiteFormsConfig,
  SiteFormStartRequest,
  SiteFormStepResult,
} from "@academorix/domain";
import { headers } from "next/headers";

import { requestAccess, requestHost } from "@/src/functions/site.function";

/*
 * The website's forms on marketing (`services/academorix/comms/marketing/src/modules/site/actions/site-forms.action.ts`, plan sites-builder
 * Stage 4): the Worker is the only caller, with its token (`SITES_FORMS_TOKEN`, a Worker secret
 * the owner sets) and the visitor's edge address for the per-network limits. The host is the only
 * academy input and comes from the request, never from the form. A form answer travels in the
 * body only, is never logged here and never cached (`no-store`). A miss or an outage is `null`:
 * the caller shows the "not available" state, never a 500.
 */

function apiBase(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

async function callHeaders(): Promise<Record<string, string>> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const token = process.env.SITES_FORMS_TOKEN?.trim();
  if (token) h["X-Sites-Forms-Token"] = token;
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  if (ip) h["X-Forwarded-For"] = ip;
  // A password-mode site's visitor: their access value, checked by the API (src/functions/site-access.function.ts).
  const access = await requestAccess();
  if (access) h["X-Site-Access"] = access;
  return h;
}

/** On / off, the code channels, the challenge key and a fresh stamp for this render. */
export async function formsConfig(kind: SiteFormKind): Promise<SiteFormsConfig | null> {
  const base = apiBase();
  const host = await requestHost();
  if (!base || !host) return null;
  try {
    const res = await fetch(`${base}/sites/forms/config?${new URLSearchParams({ host, kind })}`, {
      headers: await callHeaders(),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as SiteFormsConfig;
  } catch {
    return null;
  }
}

async function post(path: string, body: object): Promise<SiteFormStepResult | null> {
  const base = apiBase();
  const host = await requestHost();
  if (!base || !host) return null;
  try {
    const res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: await callHeaders(),
      body: JSON.stringify({ ...body, host }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as SiteFormStepResult;
  } catch {
    return null;
  }
}

/** A registration posts the ids of the consent boxes ticked (`ticked`), never a count or a yes. */
export const startForm = (
  req: Omit<SiteFormStartRequest, "host" | "consent"> & { ticked?: readonly string[] },
) => post("/sites/forms", req);

export const confirmForm = (handle: string, code: string, embed?: SiteFormEmbed | null) =>
  post("/sites/forms/confirm", { handle, code, embed: embed ?? null });

export const resendForm = (
  handle: string,
  channel: "email" | "sms" | null,
  embed?: SiteFormEmbed | null,
) => post("/sites/forms/resend", { handle, channel, embed: embed ?? null });

export const viewForm = (handle: string) => post("/sites/forms/view", { handle });

/** A request's handle as the confirm and done pages read it from the address. */
export const handleOf = (raw: string | undefined): string | null =>
  raw && /^[A-Za-z0-9_-]{32}$/.test(raw) ? raw : null;
