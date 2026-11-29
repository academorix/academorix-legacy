import { expect, type APIRequestContext } from "@playwright/test";

/*
 * Reads the emailed link a test is waiting for, from whichever inbox the environment under test delivers to:
 *
 *   mailpit  local and CI (MAILPIT_URL, default http://localhost:8025): the API's SMTP catcher.
 *   resend   staging, which sends real mail through Resend: the test addresses are on a domain that receives
 *            through Resend (E2E_INBOX_DOMAIN), and the mail is read with Resend's receiving API
 *            (`GET /emails/receiving?to=…`, then `GET /emails/receiving/{id}` for the body) using
 *            E2E_INBOX_RESEND_KEY. The key comes from the shell (the agents vault), never from this repo.
 *
 * E2E_INBOX picks one ("mailpit" | "resend"); without it, "resend" when E2E_INBOX_RESEND_KEY is set, else mailpit.
 */

const MAILPIT = (process.env.MAILPIT_URL ?? "http://localhost:8025").replace(/\/$/, "");
const RESEND_KEY = process.env.E2E_INBOX_RESEND_KEY ?? "";

export type InboxKind = "mailpit" | "resend";
export const inboxKind = (): InboxKind =>
  process.env.E2E_INBOX === "mailpit" || process.env.E2E_INBOX === "resend"
    ? process.env.E2E_INBOX
    : RESEND_KEY
      ? "resend"
      : "mailpit";

/** The domain test addresses use for the Resend inbox (staging), or null when none is configured. */
export const inboxDomain = (): string | null => process.env.E2E_INBOX_DOMAIN?.trim() || null;

/** Why the inbox can't be read here, or null when it can. */
export function inboxMissing(): string | null {
  if (inboxKind() === "resend") {
    const missing = ["E2E_INBOX_RESEND_KEY", "E2E_INBOX_DOMAIN"].filter((k) => !process.env[k]);
    return missing.length ? `set ${missing.join(", ")} to read staging mail` : null;
  }
  return null;
}

const linksIn = (text: string): string[] =>
  (text.match(/https?:\/\/[^\s"'<>]+/g) ?? []).map((u) => u.replace(/&amp;/g, "&"));

async function mailpitBodies(r: APIRequestContext, to: string, since: number): Promise<string[]> {
  const found = await r.get(
    `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}&limit=10`,
  );
  const { messages } = (await found.json()) as { messages: { ID: string; Created: string }[] };
  const out: string[] = [];
  for (const m of messages.filter((x) => Date.parse(x.Created) >= since - 5_000)) {
    const b = (await (await r.get(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as {
      Text: string;
      HTML: string;
    };
    out.push(`${b.Text}\n${b.HTML}`);
  }
  return out;
}

async function resendBodies(r: APIRequestContext, to: string, since: number): Promise<string[]> {
  const auth = { authorization: `Bearer ${RESEND_KEY}` };
  const list = await r.get(
    `https://api.resend.com/emails/receiving?limit=20&to=${encodeURIComponent(to)}`,
    { headers: auth },
  );
  expect(list.ok(), `Resend receiving list: ${list.status()}`).toBe(true);
  const { data } = (await list.json()) as { data: { id: string; created_at: string }[] };
  const out: string[] = [];
  for (const m of data.filter((x) => Date.parse(x.created_at) >= since - 5_000)) {
    const one = await r.get(`https://api.resend.com/emails/receiving/${m.id}`, { headers: auth });
    const b = (await one.json()) as { text?: string | null; html?: string | null };
    out.push(`${b.text ?? ""}\n${b.html ?? ""}`);
  }
  return out;
}

/** The first link in an email to `to` sent after `since` whose URL matches `pattern` (waits up to `timeout`). */
export async function mailedLink(
  r: APIRequestContext,
  to: string,
  since: number,
  pattern: RegExp,
  timeout = 60_000,
): Promise<string> {
  let link = "";
  await expect(async () => {
    const bodies =
      inboxKind() === "resend"
        ? await resendBodies(r, to, since)
        : await mailpitBodies(r, to, since);
    link = bodies.flatMap(linksIn).find((u) => pattern.test(u)) ?? "";
    expect(link, `an email to ${to} with a ${pattern} link`).not.toBe("");
  }).toPass({ timeout });
  return link;
}
