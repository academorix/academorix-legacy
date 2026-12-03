import { Resolver } from "node:dns/promises";

/*
 * ACA-3137 (CTO ruling 3 Dec, FIG-88) — DMARC computed IN THE APP for the assistant's inbound
 * email. Pure apart from `dnsTxtLookup` (node:dns, no Encore import); the rules read it through
 * channels/email-rule.ts `handleEmailInbound`.
 *
 * SES Mail Manager (in the configured self-host region) stores a message only when its SPF and
 * DKIM verdicts are PASS (infra/selfhost/src/mail-ingress.ts), but it has no DMARC pass result. DMARC (RFC 7489) is what
 * ties a passing SPF or DKIM domain to the From domain the link is checked against; without it
 * anyone with a domain of their own could send mail "from" a linked address. So here:
 *
 *   pass = (SPF PASS  AND the SPF MAIL FROM domain aligns with the From domain per `aspf`)
 *       OR (DKIM PASS AND the DKIM d= domain aligns with the From domain per `adkim`)
 *
 * with the policy record found by a DNS TXT lookup of `_dmarc.<From domain>`, else (no record
 * there) of `_dmarc.<organisational domain>` (RFC 7489 §6.6.3). Relaxed alignment compares the
 * organisational domains, strict the exact domains. The policy is `p`, or `sp` when the record came
 * from the organisational domain for a subdomain sender.
 *
 * Fails CLOSED everywhere (the result is PASS or the email is never answered):
 *   - no From domain, no record (none at the From domain or its organisational domain), several
 *     records, or a record that isn't DMARC1          -> MISSING;
 *   - a DNS error or a lookup over `DMARC_DNS_TIMEOUT_MS` (bounded, both lookups) -> PROCESSING_FAILED;
 *   - nothing passes aligned (whatever the policy, p=none included)                -> FAIL.
 *
 * Where the domains come from (channels/email-rule.ts `readStoredEmail`, the stored raw message):
 *   - DKIM: every `DKIM-Signature` header's `d=`. Mail Manager's DKIM PASS doesn't say WHICH
 *     signature passed, so DKIM counts as aligned only when EVERY signature's d= aligns (a signature
 *     whose d= can't be read, or none at all, aligns nothing). A sender with an extra third-party
 *     signature then has to pass on SPF instead (fails closed, never open).
 *   - SPF: the MAIL FROM domain from the `Return-Path` the receiving MTA prepends: used only when the
 *     message has exactly ONE Return-Path and it is the message's FIRST header line; anything else
 *     (none, several, below another header, the null sender `<>`) aligns nothing. First-apply check
 *     (infra/selfhost/RUNBOOK-PROD.md §11): Mail Manager writes the Return-Path as the first line.
 *
 * The organisational domain: there is no public-suffix dependency in the backend's closure (tldts is
 * only in the lockfile as a transitive dependency of other workspaces), so a small vendored rule set
 * is used (`organizationalDomain`): one label under a generic TLD; two labels under a ccTLD's
 * generic second level (co.uk, com.sa, ac.ae, gov.qa, net.au …); three under the ccTLDs whose every
 * second level is public. The one direction it can be wrong is a ccTLD second level it doesn't know
 * (e.g. a Japanese prefecture), where relaxed alignment is looser than the PSL's; DMARC still needs
 * a record at the From domain or that shorter domain, and email is read-only whatever DMARC says
 * (ACA-2738), so the reach is the read-only linked-sender check only.
 *
 * Nothing here logs, stores or returns an address, a domain or a record: the verdict is words only.
 */

/** The verdict words, as `EmailVerdicts.dmarc` reads them. */
export type DmarcResult = "PASS" | "FAIL" | "MISSING" | "PROCESSING_FAILED";

/** A DMARC policy (`p` / `sp`). */
export type DmarcPolicy = "none" | "quarantine" | "reject";

/** An alignment mode (`adkim` / `aspf`): relaxed or strict. */
export type DmarcAlignment = "r" | "s";

/** The parts of a DMARC record the gate reads. */
export interface DmarcRecord {
  p: DmarcPolicy;
  sp: DmarcPolicy;
  adkim: DmarcAlignment;
  aspf: DmarcAlignment;
}

/**
 * One TXT lookup: the name's TXT strings (each record's chunks joined), or null when the name or its
 * TXT data doesn't exist. Throws on any other DNS outcome (a timeout, SERVFAIL, refused): fail closed.
 */
export type TxtLookup = (name: string) => Promise<string[] | null>;

/** What the DMARC check reads of one email. */
export interface DmarcInput {
  /** The one From address's domain, lower case, or null. */
  fromDomain: string | null;
  /** Mail Manager's SPF verdict word. */
  spf: string;
  /** The SPF MAIL FROM domain (the trusted Return-Path), or null. */
  spfDomain: string | null;
  /** Mail Manager's DKIM verdict word. */
  dkim: string;
  /** Every DKIM-Signature's d= domain ("" for one that can't be read). */
  dkimDomains: readonly string[];
}

/** The outcome: a verdict word and the policy that applied (no domain, no record text). */
export interface DmarcVerdict {
  result: DmarcResult;
  /** The policy that applies to the From domain, or null (no record read). */
  policy: DmarcPolicy | null;
  /** Which identifier passed aligned. */
  aligned: { spf: boolean; dkim: boolean };
  /** Where the record was found: the From domain, its organisational domain, or nowhere. */
  recordAt: "domain" | "organizational" | null;
}

/** The bound on each DNS lookup (ms). */
export const DMARC_DNS_TIMEOUT_MS = 3000;

// --- domains -------------------------------------------------------------------------------------

const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** A domain lower case without its trailing dot, or null when it isn't a domain name. */
export function normalDomain(d: string | null | undefined): string | null {
  const s = (d ?? "").trim().toLowerCase().replace(/\.$/, "");
  return DOMAIN.test(s) ? s : null;
}

/** Second-level labels under a ccTLD that are public (co.uk, com.sa, ac.ae, gov.qa …). */
const GENERIC_SECOND_LEVEL: ReadonlySet<string> = new Set([
  "ac",
  "biz",
  "co",
  "com",
  "edu",
  "go",
  "gob",
  "gouv",
  "gov",
  "govt",
  "gv",
  "info",
  "law",
  "ltd",
  "me",
  "med",
  "mil",
  "mod",
  "ne",
  "net",
  "nhs",
  "nic",
  "nom",
  "or",
  "org",
  "plc",
  "police",
  "sch",
]);

/** ccTLDs whose every second level is public (`*.<tld>` in the PSL). */
const WILDCARD_CCTLD: ReadonlySet<string> = new Set([
  "bd",
  "bn",
  "ck",
  "er",
  "fk",
  "jm",
  "kh",
  "mm",
  "np",
  "pg",
]);

/**
 * The organisational domain (RFC 7489 §3.2) under the vendored rules above: the registrable domain,
 * one label more than the public suffix. Null for a public suffix itself or a non-domain.
 */
export function organizationalDomain(domain: string | null | undefined): string | null {
  const d = normalDomain(domain);
  if (!d) return null;
  const labels = d.split(".");
  const tld = labels[labels.length - 1] ?? "";
  const second = labels[labels.length - 2] ?? "";
  const ccTld = /^[a-z]{2}$/.test(tld);
  let suffix = 1;
  if (ccTld && WILDCARD_CCTLD.has(tld)) suffix = 2;
  else if (ccTld && GENERIC_SECOND_LEVEL.has(second)) suffix = 2;
  if (labels.length <= suffix) return null;
  return labels.slice(-(suffix + 1)).join(".");
}

/** Whether `id` aligns with the From domain in a mode (strict: equal; relaxed: same org domain). */
export function aligned(id: string | null, from: string, mode: DmarcAlignment): boolean {
  const a = normalDomain(id);
  const f = normalDomain(from);
  if (!a || !f) return false;
  if (mode === "s") return a === f;
  const oa = organizationalDomain(a);
  return oa !== null && oa === organizationalDomain(f);
}

// --- the record ----------------------------------------------------------------------------------

const POLICIES: ReadonlySet<string> = new Set(["none", "quarantine", "reject"]);
const asPolicy = (v: string | undefined): DmarcPolicy | null =>
  v !== undefined && POLICIES.has(v) ? (v as DmarcPolicy) : null;
const asAlignment = (v: string | undefined): DmarcAlignment => (v === "s" ? "s" : "r");

/**
 * One TXT string as a DMARC record, or null when it isn't one: `v=DMARC1` must be the first tag. A
 * missing or unknown `p` makes it no record unless `rua` is given (then `p=none`, RFC 7489 §6.6.3);
 * `sp` defaults to `p`, `adkim` / `aspf` to relaxed (an unknown value reads as the default).
 */
export function parseDmarcRecord(txt: string): DmarcRecord | null {
  const tags = txt
    .split(";")
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const i = t.indexOf("=");
      return i < 0
        ? (["", ""] as const)
        : ([t.slice(0, i).trim().toLowerCase(), t.slice(i + 1).trim()] as const);
    });
  const first = tags[0];
  if (!first || first[0] !== "v" || first[1] !== "DMARC1") return null;
  const get = (name: string): string | undefined => {
    const hit = tags.find(([k]) => k === name);
    return hit ? hit[1].toLowerCase() : undefined;
  };
  const p = asPolicy(get("p")) ?? (get("rua") ? "none" : null);
  if (!p) return null;
  return {
    p,
    sp: asPolicy(get("sp")) ?? p,
    adkim: asAlignment(get("adkim")),
    aspf: asAlignment(get("aspf")),
  };
}

/** A lookup bounded by `ms` (a slower answer is a DNS error). */
async function bounded(lookup: TxtLookup, name: string, ms: number): Promise<string[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookup(name),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("dmarc dns timeout")), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The one DMARC record at `_dmarc.<domain>`, or null (none, several). Throws on a DNS error. */
async function lookupRecord(
  domain: string,
  lookup: TxtLookup,
  ms: number,
): Promise<DmarcRecord | null> {
  const txt = await bounded(lookup, `_dmarc.${domain}`, ms);
  // Only strings that start like a DMARC record count; several of them is no record (RFC 7489 §6.6.3).
  const candidates = (txt ?? []).filter((t) => /^v\s*=\s*DMARC1\s*(;|$)/.test(t.trim()));
  if (candidates.length !== 1) return null;
  return parseDmarcRecord(candidates[0] ?? "");
}

/**
 * The policy record for a From domain: at the domain, else at its organisational domain. Null when
 * there is none; throws on a DNS error or timeout (the caller fails closed).
 */
export async function discoverDmarcRecord(
  fromDomain: string,
  lookup: TxtLookup,
  ms = DMARC_DNS_TIMEOUT_MS,
): Promise<{ record: DmarcRecord; at: "domain" | "organizational" } | null> {
  const own = await lookupRecord(fromDomain, lookup, ms);
  if (own) return { record: own, at: "domain" };
  const org = organizationalDomain(fromDomain);
  if (!org || org === fromDomain) return null;
  const inherited = await lookupRecord(org, lookup, ms);
  return inherited ? { record: inherited, at: "organizational" } : null;
}

// --- the verdict ---------------------------------------------------------------------------------

const NOTHING = { spf: false, dkim: false } as const;

/** SPF passed and its MAIL FROM domain aligns in this mode. */
const spfAligned = (i: DmarcInput, from: string, mode: DmarcAlignment): boolean =>
  i.spf === "PASS" && aligned(i.spfDomain, from, mode);

/** DKIM passed and EVERY signature's d= aligns in this mode (which one passed isn't known). */
const dkimAligned = (i: DmarcInput, from: string, mode: DmarcAlignment): boolean =>
  i.dkim === "PASS" &&
  i.dkimDomains.length > 0 &&
  i.dkimDomains.every((d) => aligned(d, from, mode));

/**
 * DMARC for one email, computed in the app (never throws). PASS only when a record exists for the
 * From domain (or its organisational domain) and SPF or DKIM passed aligned under its modes.
 */
export async function evaluateDmarc(
  input: DmarcInput,
  lookup: TxtLookup | null,
  ms = DMARC_DNS_TIMEOUT_MS,
): Promise<DmarcVerdict> {
  const from = normalDomain(input.fromDomain);
  if (!from || !lookup)
    return { result: "MISSING", policy: null, aligned: { ...NOTHING }, recordAt: null };
  // Nothing could align even relaxed: no record is needed to refuse (and no lookup is made).
  if (!spfAligned(input, from, "r") && !dkimAligned(input, from, "r"))
    return { result: "FAIL", policy: null, aligned: { ...NOTHING }, recordAt: null };
  let found: Awaited<ReturnType<typeof discoverDmarcRecord>>;
  try {
    found = await discoverDmarcRecord(from, lookup, ms);
  } catch {
    return { result: "PROCESSING_FAILED", policy: null, aligned: { ...NOTHING }, recordAt: null };
  }
  if (!found) return { result: "MISSING", policy: null, aligned: { ...NOTHING }, recordAt: null };
  const { record, at } = found;
  const policy = at === "organizational" ? record.sp : record.p;
  const pass = {
    spf: spfAligned(input, from, record.aspf),
    dkim: dkimAligned(input, from, record.adkim),
  };
  return { result: pass.spf || pass.dkim ? "PASS" : "FAIL", policy, aligned: pass, recordAt: at };
}

// --- the live lookup -----------------------------------------------------------------------------

const NO_SUCH = new Set(["ENODATA", "ENOTFOUND", "NOTFOUND", "ENONAME"]);

/**
 * The live TXT lookup over the host's resolvers (node:dns, bounded: one try per server, `ms`
 * each; `evaluateDmarc` bounds the whole lookup again). "No such name / no TXT" is null; every
 * other outcome throws, so DMARC fails closed.
 */
export function dnsTxtLookup(ms = DMARC_DNS_TIMEOUT_MS): TxtLookup {
  const resolver = new Resolver({ timeout: ms, tries: 1 });
  return async (name) => {
    try {
      const records = await resolver.resolveTxt(name);
      return records.map((chunks) => chunks.join(""));
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      if (typeof code === "string" && NO_SUCH.has(code)) return null;
      throw e instanceof Error ? e : new Error("dmarc dns error");
    }
  };
}
