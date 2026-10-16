/**
 * Figentra file contract:
 * Purpose: push one outreach segment to Resend (a Segment, formerly "Audience") and create Broadcast
 *          DRAFTS. It must never send: every broadcast is created with `send: false` and nothing here
 *          calls the send endpoint. API checked against resend.com/docs (2026-10-16): POST /segments,
 *          GET /segments, POST /contacts, POST /contacts/{email}/segments/{segment_id}, POST /broadcasts
 *          (segment_id, from, subject, html, reply_to, name, send defaults to false), GET /broadcasts,
 *          GET/POST /contact-properties (a custom property must exist before a contact can carry it).
 * Scope: tools/outreach
 * Owner: release-operations
 * Secrets: the API key arrives in the call (from RESEND_MARKETING_API_KEY, injected by tools/scripts/mcp.sh);
 *          it is never printed, logged or written. Contact errors are counted, never echoed (they name people).
 */

const API = "https://api.resend.com";
const PAUSE_MS = 300; // stays well under Resend's default 10 requests/second per team

export interface Draft {
  name: string;
  subject: string;
  html: string;
}

export interface PushResult {
  segmentId: string;
  segmentCreated: boolean;
  contactsCreated: number;
  contactsExisting: number;
  contactsFailed: number;
  drafts: { name: string; id: string | null; skipped: boolean }[];
}

type Fetch = typeof fetch;

export async function pushSegment(opts: {
  apiKey: string;
  segmentName: string;
  from: string;
  replyTo?: string;
  contacts: { email: string; firstName: string; properties: Record<string, string> }[];
  drafts: Draft[];
  fetchImpl?: Fetch;
  pauseMs?: number;
}): Promise<PushResult> {
  const f = opts.fetchImpl ?? fetch;
  const pause = opts.pauseMs ?? PAUSE_MS;
  const call = async (method: string, path: string, body?: unknown): Promise<Response> => {
    for (let attempt = 0; ; attempt++) {
      const res = await f(API + path, {
        method,
        headers: {
          Authorization: `Bearer ${opts.apiKey}`,
          "Content-Type": "application/json",
          "User-Agent": "academorix-outreach",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (pause) await new Promise((r) => setTimeout(r, pause));
      if (res.status !== 429 || attempt >= 3) return res;
      const wait = Number(res.headers.get("retry-after") ?? "1");
      await new Promise((r) => setTimeout(r, (Number.isFinite(wait) ? wait : 1) * 1000));
    }
  };
  const list = async <T>(path: string): Promise<T[]> => {
    const out: T[] = [];
    let after = "";
    for (;;) {
      const res = await call("GET", `${path}?limit=100${after ? `&after=${after}` : ""}`);
      if (!res.ok) throw new Error(`Resend GET ${path} failed: HTTP ${res.status}`);
      const page = (await res.json()) as { data: (T & { id: string })[]; has_more?: boolean };
      out.push(...page.data);
      const last = page.data.at(-1);
      if (!page.has_more || !last) return out;
      after = last.id;
    }
  };

  // 1. The segment, found by name so a re-run reuses it.
  const segments = await list<{ id: string; name: string }>("/segments");
  let segmentId = segments.find((s) => s.name === opts.segmentName)?.id;
  const segmentCreated = !segmentId;
  if (!segmentId) {
    const res = await call("POST", "/segments", { name: opts.segmentName });
    if (!res.ok) throw new Error(`Resend: creating the segment failed: HTTP ${res.status}`);
    segmentId = ((await res.json()) as { id: string }).id;
  }

  // 2. Custom properties the copy uses ({{{contact.academy}}}, {{{contact.listed_in}}}).
  const wanted = [...new Set(opts.contacts.flatMap((c) => Object.keys(c.properties)))];
  if (wanted.length) {
    const have = new Set((await list<{ key: string }>("/contact-properties")).map((p) => p.key));
    for (const key of wanted.filter((k) => !have.has(k))) {
      const res = await call("POST", "/contact-properties", { key, type: "string" });
      if (!res.ok) throw new Error(`Resend: creating property ${key} failed: HTTP ${res.status}`);
    }
  }

  // 3. Contacts. An existing contact is never updated, so an earlier unsubscribe is never undone.
  let created = 0;
  let existing = 0;
  let failed = 0;
  for (const c of opts.contacts) {
    const res = await call("POST", "/contacts", {
      email: c.email,
      ...(c.firstName ? { first_name: c.firstName } : {}),
      ...(Object.keys(c.properties).length ? { properties: c.properties } : {}),
    });
    if (res.ok) created++;
    else if (res.status === 409 || res.status === 422) existing++;
    else {
      failed++;
      continue;
    }
    const link = await call(
      "POST",
      `/contacts/${encodeURIComponent(c.email)}/segments/${encodeURIComponent(segmentId)}`,
    );
    if (!link.ok && link.status !== 409) failed++;
  }

  // 4. Drafts, skipped when one with the same name exists (re-runs don't duplicate).
  const broadcasts = await list<{ id: string; name?: string }>("/broadcasts");
  const drafts: PushResult["drafts"] = [];
  for (const d of opts.drafts) {
    if (broadcasts.some((b) => b.name === d.name)) {
      drafts.push({ name: d.name, id: null, skipped: true });
      continue;
    }
    const res = await call("POST", "/broadcasts", {
      segment_id: segmentId,
      from: opts.from,
      ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
      subject: d.subject,
      html: d.html,
      name: d.name,
      send: false,
    });
    if (!res.ok) throw new Error(`Resend: creating draft "${d.name}" failed: HTTP ${res.status}`);
    drafts.push({ name: d.name, id: ((await res.json()) as { id: string }).id, skipped: false });
  }

  return {
    segmentId,
    segmentCreated,
    contactsCreated: created,
    contactsExisting: existing,
    contactsFailed: failed,
    drafts,
  };
}
