import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import { error, info, warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { readAppSecret } from "../../lib/secrets";
import { getOrm } from "./orm";

/*
 * Website leads → Twenty CRM (self-hosted at crm.academorix.com, in the UAE).
 *
 * The landing's demo / DPA / beta / waitlist leads reach `submitWebsiteLead` (website-leads.ts):
 * either as the email fallback, or — after the landing emailed the team itself — as a CRM-only
 * hand-off (`emailed: true`). While the platform flag `marketing.crm.twenty` is on AND Twenty is
 * configured (secrets `TwentyBaseUrl` + `TwentyApiKey`), the lead is queued in `crm_leads`; this
 * job sends it to Twenty's REST API as a Person (upserted by email) plus an Opportunity, then
 * deletes the row. Flag off or Twenty not configured: nothing is stored and nothing is sent.
 *
 *   - Only the lead's business contact fields (`CRM_LEAD_FIELDS`): name, work email, phone,
 *     academy / organisation, role, size, country, plan. Never the free-text message, and never
 *     academy member, athlete, guardian or family data (a website visitor is not a member).
 *   - Idempotent: the Person is found by email before it is created (and an existing Person is
 *     only filled in, never overwritten); the Opportunity name carries the lead's short reference
 *     and is looked up before it is created; both Twenty ids are checkpointed on the row, so a
 *     retry after a lost response never makes a second record.
 *   - Retries: the website-leads pattern — the cron retries due rows with backoff (5 min,
 *     10, 20 … capped at 6 h, 12 attempts), and anything older than 30 days is purged.
 *   - Logs carry the kind, short reference, step and HTTP status only — never a field, a URL
 *     with a query or the API key.
 *   - Tests never reach Twenty: `readAppSecret` answers undefined under `encore test`, and the
 *     sync takes its config and `fetch` as arguments (crm-twenty.test.ts passes a fake).
 */

/** Twenty API key (Twenty › Settings › APIs & Webhooks). Name only; a human sets the value. */
const twentyApiKey = secret("TwentyApiKey");
/**
 * Twenty's origin, e.g. https://crm.academorix.com. Configuration rather than a credential, kept
 * as an Encore secret because services read no process environment (lib/env-config.ts).
 */
const twentyBaseUrl = secret("TwentyBaseUrl");

export const CRM_FLAG = "marketing.crm.twenty";
const MAX_ATTEMPTS = 12;
const RETENTION_DAYS = 30;
const TIMEOUT_MS = 10_000;

export type CrmLeadKind = "demo" | "waitlist" | "dpa" | "beta";

export interface CrmLeadField {
  name: string;
  value: string;
}

/** The lead fields that may go to the CRM: business contact details only. */
export const CRM_LEAD_FIELDS = [
  "name",
  "phone",
  "academy",
  "organisation",
  "role",
  "size",
  "country",
  "plan",
] as const;

const KIND_LABEL: Record<CrmLeadKind, string> = {
  demo: "Demo request",
  waitlist: "AI waitlist",
  dpa: "DPA request",
  beta: "App beta",
};

/** The landing's demo roles and sizes (`@academorix/forms` landing schema), as words. */
const ROLE_LABEL: Record<string, string> = {
  owner: "Owner or director",
  admin: "Admin or finance",
  coach: "Head coach",
  other: "Something else",
};
const SIZE_LABEL: Record<string, string> = {
  lt50: "under 50 athletes",
  "50-150": "50-150 athletes",
  "150-750": "150-750 athletes",
  gt750: "over 750 athletes",
};

/** The landing's countries → ISO code and calling code (anything else: no structured phone). */
const COUNTRY_PHONE: Record<string, { iso: string; calling: string }> = {
  "United Arab Emirates": { iso: "AE", calling: "+971" },
  "Saudi Arabia": { iso: "SA", calling: "+966" },
  Bahrain: { iso: "BH", calling: "+973" },
  Qatar: { iso: "QA", calling: "+974" },
  Kuwait: { iso: "KW", calling: "+965" },
  Oman: { iso: "OM", calling: "+968" },
};

export interface TwentyConfig {
  /** https origin, no trailing slash. */
  baseUrl: string;
  apiKey: string;
}

const ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(:\d{2,5})?$/i;

/** A usable config from raw values, or null (unset, or not an https origin). Pure. */
export function twentyConfigFrom(
  baseUrl: string | undefined,
  apiKey: string | undefined,
): TwentyConfig | null {
  const url = baseUrl?.trim().replace(/\/+$/, "") ?? "";
  const key = apiKey?.trim() ?? "";
  if (!url || !key || !ORIGIN_RE.test(url)) return null;
  return { baseUrl: url, apiKey: key };
}

/** This environment's Twenty, or null while a secret is unset (always null under `encore test`). */
export function twentyConfig(): TwentyConfig | null {
  return twentyConfigFrom(readAppSecret(twentyBaseUrl), readAppSecret(twentyApiKey));
}

/** Only the allow-listed fields, trimmed and capped (pure). */
export function crmLeadFields(fields: readonly CrmLeadField[]): CrmLeadField[] {
  const allowed = new Set<string>(CRM_LEAD_FIELDS);
  const out: CrmLeadField[] = [];
  for (const f of fields) {
    if (!allowed.has(f.name) || out.some((o) => o.name === f.name)) continue;
    const value = f.value.trim().slice(0, 200);
    if (value) out.push({ name: f.name, value });
  }
  return out;
}

export interface CrmLead {
  kind: CrmLeadKind;
  /** The landing's reference (a UUID); its first 8 characters are the visitor's reference. */
  ref: string;
  email: string;
  fields: readonly CrmLeadField[];
}

const field = (lead: CrmLead, name: string) =>
  lead.fields.find((f) => f.name === name)?.value.trim() ?? "";

export const shortRef = (ref: string) => ref.slice(0, 8);

/** "Ada Lovelace" → { firstName: "Ada", lastName: "Lovelace" } (pure). */
export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/**
 * Twenty's `phones` composite from what the visitor typed and their country (pure). A number
 * with a GCC calling code, or a GCC country and a local number, gets the country and calling
 * code; anything else keeps the digits only. Empty → null (no phone sent).
 */
export function twentyPhone(
  raw: string,
  country: string,
): {
  primaryPhoneNumber: string;
  primaryPhoneCountryCode?: string;
  primaryPhoneCallingCode?: string;
} | null {
  const digits = raw.replace(/[^\d+]/g, "");
  if (!/\d{6,}/.test(digits)) return null;
  if (digits.startsWith("+")) {
    for (const c of Object.values(COUNTRY_PHONE)) {
      if (digits.startsWith(c.calling))
        return {
          primaryPhoneNumber: digits.slice(c.calling.length),
          primaryPhoneCountryCode: c.iso,
          primaryPhoneCallingCode: c.calling,
        };
    }
    return { primaryPhoneNumber: digits };
  }
  const c = COUNTRY_PHONE[country];
  if (c)
    return {
      primaryPhoneNumber: digits.replace(/^0+/, ""),
      primaryPhoneCountryCode: c.iso,
      primaryPhoneCallingCode: c.calling,
    };
  return { primaryPhoneNumber: digits };
}

/** The Person to create for a lead (pure). */
export function personBody(lead: CrmLead, withPhone = true): Record<string, unknown> {
  const role = field(lead, "role");
  const phone = withPhone ? twentyPhone(field(lead, "phone"), field(lead, "country")) : null;
  return {
    name: splitName(field(lead, "name")),
    emails: { primaryEmail: lead.email.trim().toLowerCase() },
    ...(role ? { jobTitle: ROLE_LABEL[role] ?? role } : {}),
    ...(phone ? { phones: phone } : {}),
  };
}

/**
 * The fields an existing Person lacks, from the lead (pure): a lead never overwrites what the
 * team already has (a corrected name, a known title or number).
 */
export function personFill(
  existing: Record<string, unknown>,
  lead: CrmLead,
  withPhone = true,
): Record<string, unknown> {
  const want = personBody(lead, withPhone);
  const out: Record<string, unknown> = {};
  const name = existing.name as { firstName?: string; lastName?: string } | undefined;
  if (!name?.firstName && !name?.lastName && field(lead, "name")) out.name = want.name;
  if (!existing.jobTitle && want.jobTitle) out.jobTitle = want.jobTitle;
  const phones = existing.phones as { primaryPhoneNumber?: string } | undefined;
  if (!phones?.primaryPhoneNumber && want.phones) out.phones = want.phones;
  return out;
}

/** The Opportunity's name: what, who, how big, where, and the reference that dedupes it (pure). */
export function opportunityName(lead: CrmLead): string {
  const org = field(lead, "academy") || field(lead, "organisation") || field(lead, "name");
  const size = SIZE_LABEL[field(lead, "size")] ?? "";
  const plan = field(lead, "plan");
  const detail = [org, size, field(lead, "country"), plan ? `${plan} plan` : ""]
    .filter(Boolean)
    .join(", ");
  return `${KIND_LABEL[lead.kind]}: ${detail} [ref ${shortRef(lead.ref)}]`.slice(0, 250);
}

// --- Twenty REST client --------------------------------------------------------------------------

/** The slice of `fetch` the client uses; a test passes a fake. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class TwentyError extends Error {
  constructor(
    readonly step: string,
    readonly status: number,
  ) {
    super(`twenty ${step}: HTTP ${status}`);
    this.name = "TwentyError";
  }
}

/** The records array of a list answer (`{ data: { people: [...] } }`). */
function listOf(body: unknown): Record<string, unknown>[] {
  const data = (body as { data?: Record<string, unknown> } | null)?.data;
  if (!data || typeof data !== "object") return [];
  for (const v of Object.values(data)) if (Array.isArray(v)) return v as Record<string, unknown>[];
  return [];
}

/** The record id of a create / update answer (`{ data: { createPerson: { id } } }`). */
function idOf(body: unknown, step: string): string {
  const data = (body as { data?: Record<string, unknown> } | null)?.data;
  if (data && typeof data === "object")
    for (const v of Object.values(data)) {
      const id = (v as { id?: unknown } | null)?.id;
      if (typeof id === "string" && id) return id;
    }
  throw new TwentyError(`${step} (no id)`, 200);
}

/** Twenty's REST filter value, quoted (emails and refs never contain a quote). */
const quoted = (v: string) => `"${v.replace(/"/g, "")}"`;

export function twentyClient(cfg: TwentyConfig, fetchImpl: FetchLike) {
  const call = async (step: string, method: string, path: string, body?: unknown) => {
    const res = await fetchImpl(`${cfg.baseUrl}/rest${path}`, {
      method,
      headers: {
        authorization: `Bearer ${cfg.apiKey}`,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new TwentyError(step, res.status);
    return res.json();
  };
  const filter = (f: string) => `filter=${encodeURIComponent(f)}&limit=1`;
  return {
    async findPersonByEmail(email: string) {
      const body = await call(
        "find person",
        "GET",
        `/people?${filter(`emails.primaryEmail[eq]:${quoted(email)}`)}`,
      );
      return listOf(body)[0] ?? null;
    },
    async createPerson(person: Record<string, unknown>) {
      return idOf(await call("create person", "POST", "/people", person), "create person");
    },
    async updatePerson(id: string, patch: Record<string, unknown>) {
      await call("update person", "PATCH", `/people/${encodeURIComponent(id)}`, patch);
    },
    async findOpportunityByRef(ref: string) {
      const body = await call(
        "find opportunity",
        "GET",
        `/opportunities?${filter(`name[ilike]:${quoted(`%[ref ${shortRef(ref)}]%`)}`)}`,
      );
      return listOf(body)[0] ?? null;
    },
    async createOpportunity(opportunity: Record<string, unknown>) {
      return idOf(
        await call("create opportunity", "POST", "/opportunities", opportunity),
        "create opportunity",
      );
    },
  };
}

export interface SyncCheckpoint {
  personId: string | null;
  opportunityId: string | null;
}

/**
 * Send one lead to Twenty: upsert the Person by email, then the Opportunity (pointing at the
 * Person) unless one with this reference exists. Resumes from `done`; `save` records each id as
 * soon as Twenty answers, so a later failure never repeats a finished step. Throws TwentyError.
 */
export async function syncLeadToTwenty(
  lead: CrmLead,
  deps: {
    config: TwentyConfig;
    fetch: FetchLike;
    done?: SyncCheckpoint;
    save?: (c: SyncCheckpoint) => Promise<void>;
  },
): Promise<{ personId: string; opportunityId: string }> {
  const twenty = twentyClient(deps.config, deps.fetch);
  const state: SyncCheckpoint = {
    personId: deps.done?.personId ?? null,
    opportunityId: deps.done?.opportunityId ?? null,
  };
  if (!state.personId) {
    const email = lead.email.trim().toLowerCase();
    const existing = await twenty.findPersonByEmail(email);
    if (existing && typeof existing.id === "string") {
      state.personId = existing.id;
      const fill = personFill(existing, lead);
      if (Object.keys(fill).length > 0) {
        try {
          await twenty.updatePerson(existing.id, fill);
        } catch (e) {
          // A phone Twenty refuses must not hold the lead back: try once without it.
          if (!(e instanceof TwentyError) || e.status !== 400 || !fill.phones) throw e;
          const rest = personFill(existing, lead, false);
          if (Object.keys(rest).length > 0) await twenty.updatePerson(existing.id, rest);
        }
      }
    } else {
      try {
        state.personId = await twenty.createPerson(personBody(lead));
      } catch (e) {
        if (!(e instanceof TwentyError) || e.status !== 400 || !personBody(lead).phones) throw e;
        state.personId = await twenty.createPerson(personBody(lead, false));
      }
    }
    await deps.save?.(state);
  }
  if (!state.opportunityId) {
    const existing = await twenty.findOpportunityByRef(lead.ref);
    state.opportunityId =
      existing && typeof existing.id === "string"
        ? existing.id
        : await twenty.createOpportunity({
            name: opportunityName(lead),
            stage: "NEW",
            pointOfContactId: state.personId,
          });
    await deps.save?.(state);
  }
  return { personId: state.personId, opportunityId: state.opportunityId };
}

// --- queue + job ---------------------------------------------------------------------------------

interface CrmLeadRow {
  id: string;
  kind: CrmLeadKind;
  ref: string;
  email: string;
  fields: CrmLeadField[];
  person_id: string | null;
  opportunity_id: string | null;
  attempts: number;
}

const conn = async () => (await getOrm()).em.fork().getConnection();

/** Whether the platform flag is on (false when the flag store can't answer: fail closed). */
export async function crmFlagOn(): Promise<boolean> {
  try {
    const r = await config.platformCapabilityFlag({ key: CRM_FLAG });
    return r.on && r.source === "store";
  } catch (e) {
    warn("crm: flag unavailable", { error: e instanceof Error ? e.name : "error" });
    return false;
  }
}

/**
 * Queue a website lead for the CRM when the flag is on and Twenty is configured; otherwise store
 * nothing. Idempotent on `ref`. Never throws: the CRM must never fail a lead.
 */
export async function queueCrmLead(
  lead: CrmLead,
  ready: () => Promise<boolean> = async () => twentyConfig() !== null && (await crmFlagOn()),
): Promise<boolean> {
  try {
    if (!(await ready())) return false;
    const fields = crmLeadFields(lead.fields);
    const db = await conn();
    await db.execute(
      `INSERT INTO crm_leads (id, kind, ref, email, fields)
       VALUES (gen_random_uuid(), ?, ?, ?, ?::jsonb)
       ON CONFLICT (ref) DO NOTHING`,
      [lead.kind, lead.ref, lead.email.trim().toLowerCase(), JSON.stringify(fields)],
    );
    return true;
  } catch (e) {
    warn("crm: lead not queued", {
      kind: lead.kind,
      ref: shortRef(lead.ref),
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** One sync attempt for a queued row: deleted on success, otherwise scheduled again. */
export async function attemptCrmLead(
  row: CrmLeadRow,
  deps: { config: TwentyConfig; fetch: FetchLike },
): Promise<boolean> {
  const db = await conn();
  const lead: CrmLead = { kind: row.kind, ref: row.ref, email: row.email, fields: row.fields };
  try {
    await syncLeadToTwenty(lead, {
      ...deps,
      done: { personId: row.person_id, opportunityId: row.opportunity_id },
      save: async (c) => {
        await db.execute(
          `UPDATE crm_leads SET person_id = ?, opportunity_id = ? WHERE id = ?::uuid`,
          [c.personId, c.opportunityId, row.id],
        );
      },
    });
    await db.execute(`DELETE FROM crm_leads WHERE id = ?::uuid`, [row.id]);
    info("crm: lead synced", { kind: row.kind, ref: shortRef(row.ref) });
    return true;
  } catch (e) {
    const status = e instanceof TwentyError ? `${e.step}: ${e.status}` : "network";
    const attempts = row.attempts + 1;
    const delayMin = Math.min(5 * 2 ** (attempts - 1), 360);
    await db.execute(
      `UPDATE crm_leads SET attempts = ?, last_error = ?,
         next_attempt_at = now() + (? * interval '1 minute') WHERE id = ?::uuid`,
      [attempts, status, delayMin, row.id],
    );
    const fields = { kind: row.kind, ref: shortRef(row.ref), attempts, status };
    if (attempts >= MAX_ATTEMPTS) error("crm: lead not synced", fields);
    else warn("crm: lead not synced yet", fields);
    return false;
  }
}

/** Sync due rows (≤ 25), then purge past retention. The cron's body; tests pass a fake. */
export async function syncDueCrmLeads(
  deps: { config: TwentyConfig; fetch: FetchLike } | null,
): Promise<{ synced: number; pending: number; purged: number }> {
  const db = await conn();
  let synced = 0;
  if (deps) {
    const due = await db.execute<CrmLeadRow[]>(
      `SELECT id::text AS id, kind, ref, email, fields, person_id, opportunity_id, attempts
         FROM crm_leads WHERE next_attempt_at <= now() AND attempts < ?
        ORDER BY next_attempt_at LIMIT 25`,
      [MAX_ATTEMPTS],
    );
    for (const row of due) if (await attemptCrmLead(row, deps)) synced++;
  }
  const purged = await db.execute<{ id: string }[]>(
    `DELETE FROM crm_leads WHERE created_at < now() - (? * interval '1 day') RETURNING id`,
    [RETENTION_DAYS],
  );
  if (purged.length) warn("crm: leads purged unsynced", { count: purged.length });
  const [count] = await db.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM crm_leads`);
  return { synced, pending: count?.n ?? 0, purged: purged.length };
}

/** Sync queued leads to Twenty, then purge what is past retention. Internal (cron). */
export const syncCrmLeads = api(
  { expose: false, method: "POST", path: "/internal/marketing/crm-leads/sync" },
  async (): Promise<{ synced: number; pending: number; purged: number }> => {
    const cfg = twentyConfig();
    // Flag off or Twenty unset: send nothing (queued rows wait, and still expire after 30 days).
    const live = cfg && (await crmFlagOn()) ? { config: cfg, fetch: fetch as FetchLike } : null;
    return syncDueCrmLeads(live);
  },
);

export const _syncCrmLeads = new CronJob("marketing-crm-leads-sync", {
  title: "Send website leads to the Twenty CRM (retry with backoff + 30-day purge)",
  every: "5m",
  endpoint: syncCrmLeads,
});
