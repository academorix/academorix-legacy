import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

import {
  formChannels,
  formDetailsFrom,
  formReference,
  isSiteV2,
  maskFormEmail,
  maskFormPhone,
  normaliseFormPhone,
  normaliseFormSettings,
  SITE_FORM_CODE_MINUTES,
  SITE_FORM_KEEP_HOURS,
  SITE_FORM_MAX_SENDS,
  SITE_FORM_NOTICE_MINUTES,
  SITE_FORM_QUESTION_KINDS,
  SITE_FORM_PAUSE_MINUTES,
  SITE_FORM_RESEND_SECONDS,
  SITE_FORM_TRIES,
  SITE_LIVE_KINDS,
  SITE_LOCALES,
  SITE_LOCALE_INFO,
  fillWord,
  formatMoney,
  validateFormDetails,
  type SiteChoice,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteFormChannel,
  type SiteFormChoice,
  type SiteFormDetails,
  type SiteFormEmbed,
  type SiteFormError,
  type SiteFormKind,
  type SiteFormOutcome,
  type SiteFormQuestions,
  type SiteFormSettings,
  type SiteFormsConfig,
  type SiteFormStepResult,
  type SiteFormView,
  type SiteLiveItem,
  type SiteTrialTerms,
  type SiteSectionV2,
  type SiteLocale,
  type SiteWordText,
  birthYears,
  siteHoldingMode,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api, type Header, type Query } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import { info } from "encore.dev/log";
import {
  config,
  forms,
  iam,
  identity,
  notifications,
  people,
  scheduling,
  tenancy,
} from "~encore/clients";

import { requirePermission } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { clientIp, hit, retryAfterOf, type RateLimitRule } from "../../../../../../lib/rate-limit";
import { readAppSecret } from "../../../../../../lib/secrets";
import {
  recordAudit,
  recordSystemAudit,
  rootPathOf,
} from "../../marketing/functions/audit-publish";
import { sendLimits } from "../../../infra/cache";
import { knownTenants } from "../../campaigns/services/campaigns";
import { getOrm } from "../../../database/orm";
import { challengeProvider } from "../functions/challenge-provider";
import { inTenant, me, type Caller } from "../../campaigns/services/shared";
import { liveData, publicKey } from "./site-v2";
import { gateOpen, siteGateFor } from "../services/site-visibility-gate";
import { formConfigProgrammes } from "../functions/site-visibility-rule";
import { publishedAtOf, siteExtrasFor } from "./site-words";
import { liveCatalogue } from "../services/site-words-store";
import { countWidgetEvent } from "./site-widget-keys";
import {
  requireBodyWithin,
  SITE_START_BODY_LIMIT,
  SITE_STEP_BODY_LIMIT,
  sitesWorkerAuthorised,
} from "../services/site-worker-auth";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * The academy websites' forms (sites revamp, plan sites-builder Stage 4 §9, R6; canvas
 * SiteTrialBook, SiteTrialCode, SiteTrialInstant, SiteTrialDone, SiteChallenge, SiteRegister,
 * EmbedForms, EditorForms; open decision B, recommended option).
 *
 * Public, for the sites Worker only (`X-Sites-Forms-Token: <SitesFormsToken>`, its own header so the
 * site app never touches an Authorization header; the visitor's IP in
 * `X-Forwarded-For` is trusted only with that bearer):
 *   GET  /sites/forms/config?host=&kind=   on / off, the code channels, which programmes, the
 *                                          Turnstile site key and a signed stamp for this render
 *   POST /sites/forms                      start: validate, check the stamp and the challenge,
 *                                          keep the answer, send a 6-digit code
 *   POST /sites/forms/confirm              the code: on a match the request goes to people as a
 *                                          lead (and is booked at once when the academy chose
 *                                          automatic trials and places are open)
 *   POST /sites/forms/resend               a new code (every 60 s), or by the other channel
 *   POST /sites/forms/view                 what the confirm and done pages show (masked)
 * Console (owners and admins with `site.content.edit`, behind `sites.builder`, tenant from the
 * session):
 *   GET  /marketing/site/forms             the form settings, SMS readiness, programmes to tick
 *   PUT  /marketing/site/forms             save them (audited, ids and enums only)
 *
 * The rules (plan §9): the form must exist on the published site; the stamp is HMAC-signed per
 * render and host (too fast, expired or forged = `stale`); Turnstile is verified server side; a
 * request takes no seat; codes work 10 minutes, three wrong codes pause codes 15 minutes, a new
 * code every 60 s, 5 sends at most; an unconfirmed request and its details are deleted after 24
 * hours; once sent, the details are cleared here (people holds the lead); staff get one notice
 * per 15 minutes with a count only. Errors are enumerated codes, never an echo of what was typed.
 * Nothing here logs a form value; audit carries ids and enums.
 */

const signingKey = secret("SitesFormSigningKey");
const turnstileSecret = secret("TurnstileSecretKey");
const turnstileSiteKey = secret("TurnstileSiteKey");

/** Local `encore run` and `encore test`: no owner-set secrets there. */
const localEnv = () => {
  const e = appMeta().environment;
  return e.type === "test" || e.cloud === "local";
};
const testEnv = () => appMeta().environment.type === "test";

/** Only for local runs and tests; every deployed environment needs `SitesFormSigningKey`. */
const DEV_SIGNING_KEY = "academorix-local-site-forms-key-not-a-secret-000000";

const key = (): string | null => readAppSecret(signingKey) ?? (localEnv() ? DEV_SIGNING_KEY : null);

const hmac = (k: string, v: string) => createHmac("sha256", k).update(v).digest("base64url");
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

function same(a: string, b: string): boolean {
  const h = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(h(a), h(b));
}

// --- limits ------------------------------------------------------------------------------------

/** Board: "Online requests from this network are paused for one hour." */
export const START_IP: RateLimitRule = {
  bucket: "site-form-start-ip",
  max: 10,
  windowMs: 3_600_000,
};
export const START_CONTACT: RateLimitRule = {
  bucket: "site-form-contact",
  max: 5,
  windowMs: 3_600_000,
};
export const START_TENANT: RateLimitRule = {
  bucket: "site-form-tenant",
  max: 300,
  windowMs: 3_600_000,
};
/**
 * Text messages only: a lower per-academy cap than `START_TENANT`, because every text is billed
 * to the academy's own provider account and rotating addresses get past the per-address limit.
 * Counted in its own bucket, so email and in-app requests keep the 300 an hour above.
 */
export const SITE_FORM_SMS_PER_HOUR = 60;
export const START_SMS_TENANT: RateLimitRule = {
  bucket: "site-form-sms-tenant",
  max: SITE_FORM_SMS_PER_HOUR,
  windowMs: 3_600_000,
};

/** The extra per-academy rule a send on `channel` falls under: only the text channel has one. */
export function smsRuleFor(channel: string | null | undefined): RateLimitRule | null {
  return channel === "sms" ? START_SMS_TENANT : null;
}

/**
 * The channel a resend's new code goes out on: the one asked for when it differs from the
 * request's current one (a switch), else the current one. The text cap is read for THIS channel
 * before the code rotates (pure; exported for tests).
 */
export function resendChannel(
  current: string | null | undefined,
  wanted: string | null | undefined,
): string | null {
  return wanted && wanted !== current ? wanted : (current ?? null);
}

export const STEP_IP: RateLimitRule = { bucket: "site-form-step-ip", max: 60, windowMs: 600_000 };
export const CONFIG_IP: RateLimitRule = {
  bucket: "site-form-config-ip",
  max: 300,
  windowMs: 600_000,
};

/** A form posted sooner than this after it was drawn is a robot. */
const MIN_FILL_MS = 3_000;
const MAX_FILL_MS = 2 * 3_600_000;

// --- the Worker's bearer and the visitor's address --------------------------------------------

// The bearer (`SitesFormsToken`) and the body caps live in ./site-worker-auth.ts, shared with
// the widget counter.
const authorised = sitesWorkerAuthorised;

function refuse(): never {
  // The same answer as an unknown host: nothing tells a stranger the route exists.
  throw coded.notFound("marketing_site_not_found", "site not found");
}

function visitorIp(forwarded: string | undefined): string {
  const fwd = forwarded?.split(",")[0]?.trim();
  return fwd || clientIp();
}

async function limit(rule: RateLimitRule, value: string): Promise<boolean> {
  if (value === "unknown" && testEnv()) return true;
  try {
    await hit(sendLimits, rule, value);
    return true;
  } catch (e) {
    if (retryAfterOf(e) !== null) return false;
    throw e;
  }
}

// --- the signed stamp (plan §9.4) ---------------------------------------------------------------

/** `<ms>.<nonce>.<sig>`: signed per render and host (pure; exported for tests). */
export function makeStamp(k: string, host: string, now = Date.now(), nonce = randomUUID()): string {
  return `${now}.${nonce}.${hmac(k, `stamp|${host}|${now}|${nonce}`).slice(0, 32)}`;
}

export function checkStamp(
  k: string,
  host: string,
  stamp: string,
  now = Date.now(),
  minFill = MIN_FILL_MS,
): "ok" | "stale" {
  const [ts, nonce, sig] = stamp.split(".");
  if (!ts || !nonce || !sig || !/^\d{10,16}$/.test(ts)) return "stale";
  if (!same(sig, hmac(k, `stamp|${host}|${ts}|${nonce}`).slice(0, 32))) return "stale";
  const age = now - Number(ts);
  return age >= minFill && age <= MAX_FILL_MS ? "ok" : "stale";
}

/** The request's opaque handle: derived, never stored (only its SHA-256 is). */
export const handleFor = (k: string, tenantId: string, idemKey: string): string =>
  hmac(k, `handle|${tenantId}|${idemKey}`).slice(0, 32);

const codeHash = (k: string, id: string, code: string) => hmac(k, `code|${id}|${code}`);

let codeSource: () => string = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** Tests only: a known code. */
export function setSiteFormCodeForTests(fn: (() => string) | null): void {
  codeSource = fn ?? (() => String(randomInt(0, 1_000_000)).padStart(6, "0"));
}

// --- Turnstile (R6) -------------------------------------------------------------------------------

async function challengePassed(token: string | null, ip: string): Promise<boolean> {
  // The provider port (./challenge-provider.ts): the real Turnstile when its secret is set, a
  // recording fake in tests and previews (ADR 0017).
  const provider = challengeProvider(readAppSecret(turnstileSecret));
  // Local runs and tests have no Turnstile; every deployed environment must.
  if (!provider) return localEnv();
  return provider.verify({ token: token ?? "", ip });
}

// --- the site behind a host ----------------------------------------------------------------------

interface Site {
  tenantId: string;
  /** The academy's name (the family's copy says it). */
  name: string;
  doc: SiteDocumentV2;
  salt: string;
  timeZone: string;
  /**
   * The site is in its coming soon mode (site-visibility.ts): only the question form is open, as
   * the holding page's "Notify me when we open"; nothing of a published document is read.
   */
  notifyOnly?: boolean;
}

/** The empty document a coming soon site's notify form runs against (no page, no section). */
const holdingDoc = (locale: string): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: SITE_LOCALES.find((l) => l === locale) ?? "en",
  locales: [SITE_LOCALES.find((l) => l === locale) ?? "en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [],
  seo: {},
});

/**
 * The academy behind a host whose forms this visitor may use: its published redesigned site when
 * the site is open to them (live, or password with their access value), else the coming soon
 * page's notify form only; null for a site in maintenance, a locked password site, an unknown host.
 */
async function siteOf(host: string, access?: string): Promise<Site | null> {
  const h = host.trim().toLowerCase().slice(0, 253);
  if (!h) return null;
  const { academy } = await tenancy.academyProfile({ siteHost: h });
  if (!academy) return null;
  const gate = await siteGateFor(academy.id);
  if (!gateOpen(gate, academy.id, access?.slice(0, 80)))
    return siteHoldingMode(gate.mode, gate.published, false) === "coming_soon"
      ? {
          tenantId: academy.id,
          name: academy.name,
          doc: holdingDoc(academy.defaultLocale ?? "en"),
          salt: "",
          timeZone: academy.timezone ?? "UTC",
          notifyOnly: true,
        }
      : null;
  const row = await withTenant(await getOrm(), { tenantID: academy.id }, async (em) => {
    const [r] = await em.execute<
      { published: SiteDocument | SiteDocumentV2 | null; data_salt: string | null }[]
    >(`SELECT published, data_salt FROM site_documents WHERE tenant_id = ?::uuid`, [tid(em)]);
    return r ?? null;
  });
  if (!row?.published || !row.data_salt || !isSiteV2(row.published)) return null;
  return {
    tenantId: academy.id,
    name: academy.name,
    doc: row.published,
    salt: row.data_salt,
    timeZone: academy.timezone ?? "UTC",
  };
}

/** Whether `kind`'s form is open on this site: the notify form only, while it is coming soon. */
const formOpen = (site: Site, kind: SiteFormKind): boolean =>
  site.notifyOnly ? kind === "enquiry" : hasForm(site.doc, kind);

/**
 * The question a notify form sends when the visitor wrote none: what staff read on the lead (the
 * academy's own enquiries, in English like the other staff-side lines of a website request).
 */
export const NOTIFY_QUESTION = "Please tell me when the website opens.";

type ChoiceSection = SiteSectionV2 & { items: SiteChoice[] };

const shown = (doc: SiteDocumentV2): SiteSectionV2[] =>
  doc.pages.filter((p) => !p.hidden).flatMap((p) => p.sections.filter((s) => !s.hidden));

const liveOf = (doc: SiteDocumentV2, kind: string): ChoiceSection[] =>
  shown(doc).filter(
    (s): s is ChoiceSection =>
      s.kind === kind &&
      (SITE_LIVE_KINDS as readonly string[]).includes(s.kind) &&
      Array.isArray((s as { items?: unknown }).items),
  );

/** The form exists only where the published site shows its section (plan §9.3). */
export function hasForm(doc: SiteDocumentV2, kind: SiteFormKind): boolean {
  const k = kind === "trial" ? "trials" : kind === "register" ? "programmes" : "contact";
  return shown(doc).some((s) => s.kind === k);
}

/** The ref behind a public key among a kind's chosen records, or null. */
function refOf(site: Site, kind: string, k: string | null): string | null {
  if (!k) return null;
  for (const s of liveOf(site.doc, kind))
    for (const c of s.items) if (publicKey(site.salt, c.ref) === k) return c.ref;
  return null;
}

// --- settings ------------------------------------------------------------------------------------

async function readSettings(em: EntityManager): Promise<SiteFormSettings> {
  const [r] = await em.execute<{ settings: unknown }[]>(
    `SELECT settings FROM site_form_settings WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return normaliseFormSettings(r?.settings);
}

async function smsState(tenantId: string): Promise<{ ready: boolean; provider: string | null }> {
  return notifications
    .siteFormSmsReady({ tenantId })
    .catch(() => ({ ready: false, provider: null }));
}

async function smsReady(tenantId: string): Promise<boolean> {
  return (await smsState(tenantId)).ready;
}

// --- rows ------------------------------------------------------------------------------------------

interface Row {
  id: string;
  kind: SiteFormKind;
  status: "pending" | "sent" | "expired";
  locale: SiteLocale;
  channel: SiteFormChannel;
  details:
    | (SiteFormDetails & {
        forWhom?: string | null;
        answers?: { id: string; value: string }[];
        /** The consent boxes the server found ticked, and when (register only; SI32). */
        consent?: { given: string[]; at: string };
        /** The version of the academy's questions the answers were given to (SI20 e). */
        questionsKey?: string | null;
        questionsVersion?: number | null;
      })
    | null;
  choice: SiteFormChoice & { ageBand?: string | null };
  contact_masks: { email: string | null; sms: string | null };
  code_hash: string | null;
  code_expires_at: Date | null;
  tries: number;
  paused_until: Date | null;
  sends: number;
  resend_at: Date | null;
  outcome: SiteFormOutcome | null;
  seq: number | null;
  created_at: Date;
  expires_at: Date;
  sent_at: Date | null;
}

const COLS = `id::text AS id, kind, status, locale, channel, details, choice, contact_masks, code_hash,
  code_expires_at, tries, paused_until, sends, resend_at, outcome, seq, created_at, expires_at, sent_at`;

async function rowBy(
  em: EntityManager,
  field: "handle_hash" | "idem_hash",
  value: string,
): Promise<Row | null> {
  const [r] = await em.execute<Row[]>(
    `SELECT ${COLS} FROM site_form_requests WHERE tenant_id = ?::uuid AND ${field} = ? FOR UPDATE`,
    [tid(em), value],
  );
  return r ?? null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

/** What the family's own pages may show about a request (masked; exported for tests). */
export function viewOf(
  r: Row,
  channels: readonly SiteFormChannel[],
  duplicate = false,
  now = new Date(),
): SiteFormView {
  const masks = r.contact_masks;
  const otherCh: SiteFormChannel = r.channel === "sms" ? "email" : "sms";
  const other = channels.includes(otherCh) && masks[otherCh] ? otherCh : null;
  const paused = r.paused_until && new Date(r.paused_until) > now ? iso(r.paused_until) : null;
  const expired =
    r.status === "expired" || (r.status === "pending" && new Date(r.expires_at) <= now);
  return {
    kind: r.kind,
    status: expired ? "expired" : r.status === "sent" ? "sent" : paused ? "paused" : "pending",
    channel: r.channel,
    to: masks[r.channel] ?? "",
    other,
    resendAt: iso(r.resend_at),
    pausedUntil: paused,
    codeExpiresAt: iso(r.code_expires_at),
    triesLeft: Math.max(0, SITE_FORM_TRIES - r.tries),
    outcome: r.outcome,
    reference: r.seq ? formReference(r.kind, r.seq) : null,
    sentAt: iso(r.sent_at),
    // The family's copy goes only to the contact the code proved, so that is the only one named
    // (the other was never verified and received nothing), and only once the form was sent.
    copies:
      r.status === "sent" && masks[r.channel]
        ? [{ channel: r.channel, to: masks[r.channel]! }]
        : [],
    choice: {
      trial: r.choice.trial,
      programme: r.choice.programme,
      branch: r.choice.branch,
      sport: r.choice.sport,
    },
    ageBand: r.choice.ageBand ?? r.details?.ageBand ?? null,
    duplicate,
  };
}

const step = (
  error: SiteFormError | null,
  o: Partial<Pick<SiteFormStepResult, "fields" | "handle" | "view">> = {},
): SiteFormStepResult => ({
  ok: !error,
  error,
  fields: o.fields ?? [],
  handle: o.handle ?? null,
  view: o.view ?? null,
});

/**
 * The text message that carries a code, in the form's language (pure; exported for tests): the
 * catalogue's `email.smsCode` for that language, English where the language has none yet. Null
 * when the catalogue has no such phrase (the notifications service then writes its own words).
 */
export function smsCodeText(
  phrase: SiteWordText | undefined,
  locale: SiteLocale,
  vars: { code: string; academy: string; minutes: number },
): string | null {
  const t = phrase?.[locale]?.trim() || phrase?.en?.trim();
  if (!t) return null;
  const out = fillWord(t, vars);
  return out.includes(vars.code) ? out : null;
}

async function sendCode(site: Site, r: Row, to: string, code: string): Promise<boolean> {
  const smsText =
    r.channel === "sms"
      ? smsCodeText(
          await liveCatalogue()
            .then((c) => c.words["email.smsCode"])
            .catch(() => undefined),
          r.locale,
          { code, academy: site.name, minutes: SITE_FORM_CODE_MINUTES },
        )
      : null;
  const res = await notifications
    .siteFormCode({
      tenantId: site.tenantId,
      channel: r.channel,
      to,
      code,
      minutes: SITE_FORM_CODE_MINUTES,
      locale: r.locale,
      ...(smsText ? { smsText } : {}),
      key: `${r.id}:${r.sends}`,
    })
    .catch(() => ({ status: "failed" as const }));
  // Local runs and tests have no provider ("skipped"): the flow still works there.
  return res.status === "sent" || (res.status === "skipped" && localEnv());
}

/** A new code on `r` (inside the request's transaction): stores its HMAC and the limits. */
async function newCode(em: EntityManager, k: string, r: Row, now: Date): Promise<string> {
  const code = codeSource();
  r.code_hash = codeHash(k, r.id, code);
  r.code_expires_at = new Date(now.getTime() + SITE_FORM_CODE_MINUTES * 60_000);
  r.resend_at = new Date(now.getTime() + SITE_FORM_RESEND_SECONDS * 1000);
  r.sends += 1;
  await em.execute(
    `UPDATE site_form_requests SET code_hash = ?, code_expires_at = ?, resend_at = ?, sends = ?, channel = ?
      WHERE tenant_id = ?::uuid AND id = ?::uuid`,
    [r.code_hash, r.code_expires_at, r.resend_at, r.sends, r.channel, tid(em), r.id],
  );
  return code;
}

// --- the academy's own registration questions (platform/forms, ADR 0027) -----------------------

const REGISTRATION_TARGET = "people.registration";

/** The published form the academy assigned to registrations, as the public form draws it. */
async function questionsOf(tenantId: string): Promise<SiteFormQuestions | null> {
  const { form } = await forms
    .formForTarget({ tenantId, target: REGISTRATION_TARGET })
    .catch(() => ({ form: null }));
  if (!form) return null;
  const fields = form.document.sections
    .flatMap((s) => s.fields)
    .filter((f) => (SITE_FORM_QUESTION_KINDS as readonly string[]).includes(f.kind))
    .slice(0, 10)
    .map((f) => ({
      id: f.key,
      kind: f.kind,
      label: f.label,
      description: f.description ?? null,
      required: f.required === true,
      options: (f.options ?? []).slice(0, 20),
      maxLength: f.validation?.maxLength ?? null,
    }));
  return fields.length ? { key: form.key, version: form.version, fields } : null;
}

/**
 * Whether the academy's registration form is on (a published form is assigned to registrations):
 * the editor's Form panel says "Register needs your registration form" without it. False on any
 * doubt.
 */
export async function registrationFormReady(tenantId: string): Promise<boolean> {
  const { form } = await forms
    .formForTarget({ tenantId, target: REGISTRATION_TARGET })
    .catch(() => ({ form: null }));
  return !!form;
}

/** Answers checked against the version the family answered; null when they don't pass. */
async function checkedAnswers(
  tenantId: string,
  formKey: string | null | undefined,
  version: number | null | undefined,
  answers: { id: string; value: string }[],
): Promise<{ id: string; value: string }[] | null> {
  if (!formKey || !Number.isInteger(version)) return answers.length ? null : [];
  const values: Record<string, unknown> = {};
  for (const a of answers)
    values[a.id] = a.value === "true" ? true : a.value === "false" ? false : a.value;
  try {
    const r = await forms.checkSubmission({
      tenantId,
      target: REGISTRATION_TARGET,
      key: formKey,
      version: version!,
      answers: values,
    });
    return Object.entries(r.answers).map(([id, v]) => ({
      id: id.slice(0, 40),
      value: (Array.isArray(v) ? v.join(", ") : String(v ?? "")).slice(0, 200),
    }));
  } catch {
    return null;
  }
}

// --- config ----------------------------------------------------------------------------------------

export const siteFormsConfig = api(
  { expose: true, auth: false, method: "GET", path: "/sites/forms/config", sensitive: true },
  async (req: {
    workerToken?: Header<"X-Sites-Forms-Token">;
    forwardedFor?: Header<"X-Forwarded-For">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
    host: Query<"host">;
    kind: Query<"kind">;
  }): Promise<SiteFormsConfig> =>
    guard(async () => {
      if (!authorised(req.workerToken)) refuse();
      const off = (): SiteFormsConfig => ({
        on: false,
        channels: ["email"],
        trialMode: "staff",
        programmes: null,
        challengeKey: null,
        stamp: "",
        questions: null,
      });
      const kind = (["trial", "register", "enquiry"] as const).find((x) => x === req.kind);
      const k = key();
      if (!kind || !k) return off();
      if (!(await limit(CONFIG_IP, visitorIp(req.forwardedFor)))) return off();
      const site = await siteOf(req.host ?? "", req.siteAccess);
      if (!site || !formOpen(site, kind)) return off();
      const settings = await withTenant(await getOrm(), { tenantID: site.tenantId }, readSettings);
      return {
        on: true,
        channels: formChannels(settings.confirmBy, await smsReady(site.tenantId)),
        trialMode: settings.trialMode,
        // The coming soon page's notify form: no programmes, never the academy's list.
        programmes: formConfigProgrammes(
          site.notifyOnly === true,
          settings.bookable,
          settings.programmes,
          (ref) => publicKey(site.salt, ref),
        ),
        challengeKey: readAppSecret(turnstileSiteKey) ?? null,
        stamp: makeStamp(k, site.tenantId + "|" + (req.host ?? "").toLowerCase()),
        questions: kind === "register" ? await questionsOf(site.tenantId) : null,
      };
    }),
);

// --- start ------------------------------------------------------------------------------------------

interface StartRequest {
  workerToken?: Header<"X-Sites-Forms-Token">;
  forwardedFor?: Header<"X-Forwarded-For">;
  /** A password-mode site's visitor access value (site-visibility.ts). */
  siteAccess?: Header<"X-Site-Access">;
  host: string;
  kind: string;
  locale: string;
  stamp: string;
  challenge: string | null;
  idempotencyKey: string;
  channel: string;
  choice: {
    trial: string | null;
    programme: string | null;
    branch: string | null;
    sport: string | null;
  };
  details: Record<string, unknown>;
  forWhom?: string | null;
  answers?: { id: string; value: string }[];
  questionsKey?: string | null;
  questionsVersion?: number | null;
  /**
   * The ids of the consent boxes the family ticked ("guardian", "terms"), never a count or a yes: the
   * server works out which are required (SI32). An older post that carries `consent` instead is
   * read as nothing ticked.
   */
  ticked?: string[] | null;
  /** Set by the Worker when the form runs in a widget frame. */
  embed?: SiteFormEmbed | null;
}

const KEY_RE = /^[A-Za-z0-9_-]{6,64}$/;
const cleanKey = (v: string | null | undefined) => (v && KEY_RE.test(v) ? v : null);
const SPORT_RE = /^[a-z][a-z0-9_-]{1,31}$/;

interface TrialFacts {
  item: SiteLiveItem | null;
  ref: string | null;
  teamRef: string | null;
}

async function trialFacts(site: Site, trialKey: string | null): Promise<TrialFacts | "gone"> {
  if (!trialKey) return { item: null, ref: null, teamRef: null };
  const ref = refOf(site, "trials", trialKey);
  if (!ref) return "gone";
  const data = await liveData(site.tenantId, site.doc, site.salt, site.timeZone);
  const item =
    data.sections
      .filter((s) => s.kind === "trials")
      .flatMap((s) => s.items)
      .find((i) => i.key === trialKey) ?? null;
  if (!item) return "gone";
  const teams = await scheduling
    .siteTrialTeams({ tenantId: site.tenantId, refs: [ref] })
    .catch(() => ({ trials: [] }));
  return { item, ref, teamRef: teams.trials[0]?.teamRef ?? null };
}

/**
 * The consent boxes a registration needs (pure; exported for tests): the guardian's tick when a child
 * is registered, and the terms tick when the site links terms or refunds (the form's own rule).
 */
export function requiredConsents(
  doc: { pages: readonly { path: string; hidden?: boolean }[] },
  forWhom: "self" | "child" | null,
): string[] {
  const links = doc.pages.some((p) => !p.hidden && (p.path === "/terms" || p.path === "/refunds"));
  return [...(forWhom === "child" ? ["guardian"] : []), ...(links ? ["terms"] : [])];
}

export const startSiteForm = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/forms",
    sensitive: true,
    bodyLimit: 131072, // 2 × SITE_START_BODY_LIMIT (a literal: Encore reads the options statically)
  },
  async (req: StartRequest): Promise<SiteFormStepResult> =>
    guard(async () => {
      if (!authorised(req.workerToken)) refuse();
      requireBodyWithin(req, SITE_START_BODY_LIMIT);
      const k = key();
      const kind = (["trial", "register", "enquiry"] as const).find((x) => x === req.kind);
      const locale = SITE_LOCALES.find((x) => x === req.locale) ?? "en";
      const channel = (["email", "sms"] as const).find((x) => x === req.channel);
      if (!k || !kind || !channel || !KEY_RE.test(req.idempotencyKey ?? "")) return step("invalid");
      const ip = visitorIp(req.forwardedFor);
      if (!(await limit(START_IP, ip))) return step("rate_limited");
      const host = (req.host ?? "").toLowerCase();
      const site = await siteOf(host, req.siteAccess);
      if (!site) return step("not_found");
      if (
        checkStamp(
          k,
          site.tenantId + "|" + host,
          req.stamp ?? "",
          Date.now(),
          testEnv() ? 0 : MIN_FILL_MS,
        ) !== "ok"
      )
        return step("stale");
      if (!formOpen(site, kind)) return step("form_off");
      const orm = await getOrm();
      const idemHash = sha(`${site.tenantId}|${req.idempotencyKey}`);
      const handle = handleFor(k, site.tenantId, req.idempotencyKey);
      const settings = await withTenant(orm, { tenantID: site.tenantId }, readSettings);
      const channels = formChannels(settings.confirmBy, await smsReady(site.tenantId));

      // A double submit of the same form is the same request (idempotency, "already sent").
      const had = await withTenant(orm, { tenantID: site.tenantId }, (em) =>
        rowBy(em, "idem_hash", idemHash),
      );
      if (had) return step(null, { handle, view: viewOf(had, channels, had.status === "sent") });

      if (!(await challengePassed(req.challenge, ip))) return step("challenge_failed");
      const typedDetails = formDetailsFrom(req.details ?? {});
      // The coming soon page's notify form asks no question: staff read what it is for.
      const details =
        site.notifyOnly && !typedDetails.message
          ? { ...typedDetails, message: NOTIFY_QUESTION }
          : typedDetails;
      const forWhom = req.forWhom === "self" ? "self" : kind === "register" ? "child" : null;
      // The server decides the consent (SI32): what is required for this registration, and whether
      // every required box is among those ticked.
      const needs = kind === "register" ? requiredConsents(site.doc, forWhom) : [];
      const tickedNow = new Set(
        (Array.isArray(req.ticked) ? req.ticked : []).filter((t) => typeof t === "string"),
      );
      const given = needs.filter((c) => tickedNow.has(c));
      const fields = validateFormDetails(details, {
        channel,
        channels,
        consent: kind === "register" ? given.length === needs.length : undefined,
      });
      // "For myself" is an adult and a child is a child, checked against the birth year here, not in the page (SI20).
      if (kind === "register" && forWhom) {
        const by = details.birthYear;
        if (
          (forWhom === "self" && by == null) ||
          (by != null && !birthYears(new Date(), forWhom).includes(by))
        )
          fields.push({ field: "birthYear", code: "birth_year_invalid" });
      }
      if (fields.length) return step("invalid", { fields });
      const phone = normaliseFormPhone(details.phone);
      const contactKey = sha((channel === "sms" ? phone : details.email) ?? "");
      if (!(await limit(START_CONTACT, contactKey))) return step("rate_limited");
      if (!(await limit(START_TENANT, site.tenantId))) return step("rate_limited");
      // Text messages cost the academy money: their own, lower cap (tenant from the host).
      const smsRule = smsRuleFor(channel);
      if (smsRule && !(await limit(smsRule, site.tenantId))) return step("rate_limited");

      const choice: SiteFormChoice & { ageBand: string | null } = {
        trial: kind === "trial" ? cleanKey(req.choice?.trial) : null,
        programme: cleanKey(req.choice?.programme),
        branch: cleanKey(req.choice?.branch),
        sport: req.choice?.sport && SPORT_RE.test(req.choice.sport) ? req.choice.sport : null,
        ageBand: details.ageBand,
      };
      const facts = await trialFacts(site, choice.trial);
      if (facts === "gone") return step("session_started");
      if (facts.item && !facts.item.bookable) return step("session_full");
      if (settings.bookable === "chosen") {
        const team = kind === "trial" ? facts.teamRef : refOf(site, "programmes", choice.programme);
        if ((kind !== "enquiry" || team) && (!team || !settings.programmes.includes(team)))
          return step("form_off");
      }
      if (kind === "register" && choice.programme && !refOf(site, "programmes", choice.programme))
        return step("invalid", { fields: [] });
      const typed = (req.answers ?? [])
        .slice(0, 10)
        .filter((a) => typeof a?.id === "string" && typeof a?.value === "string");
      const answers =
        kind === "register"
          ? await checkedAnswers(site.tenantId, req.questionsKey, req.questionsVersion, typed)
          : [];
      if (!answers)
        return step("invalid", { fields: [{ field: "answers", code: "answer_invalid" }] });

      const now = new Date();
      const id = randomUUID();
      const r: Row = {
        id,
        kind,
        status: "pending",
        locale,
        channel,
        details: {
          ...details,
          phone,
          forWhom,
          answers,
          ...(answers.length
            ? {
                questionsKey: req.questionsKey ?? null,
                questionsVersion: req.questionsVersion ?? null,
              }
            : {}),
          ...(kind === "register" ? { consent: { given, at: new Date().toISOString() } } : {}),
        },
        choice,
        contact_masks: {
          email: details.email ? maskFormEmail(details.email) : null,
          sms: phone ? maskFormPhone(phone) : null,
        },
        code_hash: null,
        code_expires_at: null,
        tries: 0,
        paused_until: null,
        sends: 0,
        resend_at: null,
        outcome: null,
        seq: null,
        created_at: now,
        expires_at: new Date(now.getTime() + SITE_FORM_KEEP_HOURS * 3_600_000),
        sent_at: null,
      };
      const code = await withTenant(orm, { tenantID: site.tenantId }, async (em) => {
        const inserted = await em.execute<{ id: string }[]>(
          `INSERT INTO site_form_requests
             (tenant_id, id, kind, status, locale, channel, details, choice, contact_masks, idem_hash,
              handle_hash, created_at, expires_at)
           VALUES (?::uuid, ?::uuid, ?, 'pending', ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, idem_hash) DO NOTHING
           RETURNING id::text AS id`,
          [
            tid(em),
            id,
            kind,
            locale,
            channel,
            JSON.stringify(r.details),
            JSON.stringify(choice),
            JSON.stringify(r.contact_masks),
            idemHash,
            sha(handle),
            now,
            r.expires_at,
          ],
        );
        if (!inserted.length) return null;
        return newCode(em, k, r, now);
      });
      if (code === null) {
        const again = await withTenant(orm, { tenantID: site.tenantId }, (em) =>
          rowBy(em, "idem_hash", idemHash),
        );
        return again
          ? step(null, { handle, view: viewOf(again, channels, again.status === "sent") })
          : step("unavailable");
      }
      const to = channel === "sms" ? phone! : details.email!;
      if (!(await sendCode(site, r, to, code)))
        return step("unavailable", { handle, view: viewOf(r, channels) });
      await countFormStep(host, req.embed, kind, "started");
      return step(null, { handle, view: viewOf(r, channels) });
    }),
);

// --- the family's copy (SiteTrialDone, SiteTrialInstant "The booking email") ----------------------

type CopyLocale = SiteLocale;

const fillIn = (t: string, v: Record<string, string>) =>
  t.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

/** A site text in the visitor's language, else the site's default, else any. */
function textIn(
  t: Record<string, string> | null | undefined,
  locale: string,
  fallback: string,
): string | null {
  if (!t) return null;
  return t[locale] || t[fallback] || Object.values(t).find(Boolean) || null;
}

/** The language's words with English under them: a phrase still to be translated reads in English. */
export function familyWords(
  words: Partial<Record<SiteLocale, Record<string, string>>> | undefined,
  locale: SiteLocale,
): Record<string, string> {
  return { ...words?.en, ...words?.[locale] };
}

/**
 * The family's copy in their language (pure; exported for tests): the title and the lines of the
 * email, the first line also the text message. The words are the platform catalogue's for this
 * academy, its own over the fixed-list ones already applied (`words`: the language's map from
 * `siteExtrasFor`); the trial's price row comes from the academy's own trial setting. Session
 * words only, never a name. A phrase the catalogue does not have leaves its line out.
 */
export function familyCopy(
  locale: CopyLocale,
  words: Readonly<Record<string, string>>,
  o: {
    kind: SiteFormKind;
    outcome: SiteFormOutcome;
    academy: string;
    group: string | null;
    place: string | null;
    /** The session's wall time as the site shows it ("2026-11-23T16:30"). */
    startsAt: string | null;
    reference: string;
    /** The academy's own trial setting (null = not chosen: no price row). */
    trial?: SiteTrialTerms | null;
  },
): { title: string; lines: string[] } {
  const w = (name: string, vars: Record<string, string> = {}): string | null => {
    const t = words[`email.${name}`];
    return t ? fillIn(t, vars) : null;
  };
  const keep = (...xs: (string | null)[]): string[] => xs.filter((x): x is string => !!x);
  const ref = w("reference", { ref: o.reference });
  if (o.outcome === "booked" && o.startsAt) {
    const when = new Intl.DateTimeFormat(SITE_LOCALE_INFO[locale].intlTag, {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(new Date(`${o.startsAt.slice(0, 16)}:00Z`));
    const line = w(o.place ? "bookedLine" : "bookedLineNoPlace", {
      group: o.group ?? "",
      when,
      place: o.place ?? "",
    });
    const price =
      o.trial?.kind === "priced"
        ? w("priceRow", {
            price: formatMoney(
              { amountMinor: o.trial.priceMinor, currency: o.trial.currency },
              "en",
            ),
          })
        : o.trial?.kind === "free"
          ? w("priceFree")
          : null;
    return { title: w("booked") ?? "", lines: keep(line, ref, price, w("cantCome")) };
  }
  const title = w(o.kind === "trial" ? "trial" : o.kind === "register" ? "register" : "enquiry");
  const line = w(o.kind === "enquiry" ? "answerLine" : "requestLine", { academy: o.academy });
  return { title: title ?? "", lines: keep(line, ref, o.kind === "enquiry" ? null : w("closing")) };
}

// --- confirm -----------------------------------------------------------------------------------------

interface HandleRequest {
  workerToken?: Header<"X-Sites-Forms-Token">;
  forwardedFor?: Header<"X-Forwarded-For">;
  /** A password-mode site's visitor access value (site-visibility.ts). */
  siteAccess?: Header<"X-Site-Access">;
  host: string;
  handle: string;
  /** Set by the Worker when the form runs in a widget frame (the frame's key and embedding page). */
  embed?: SiteFormEmbed | null;
}

/**
 * A form step from a widget frame (EmbedUsage "N started · N sent"): counted per key and
 * embedding origin on the Keys and Usage tabs. Ids and an origin only; a bad key or origin is
 * dropped without a word (the count never changes the family's answer).
 */
async function countFormStep(
  host: string,
  embed: SiteFormEmbed | null | undefined,
  kind: string,
  event: "started" | "sent" | "confirmed",
): Promise<void> {
  if (!embed || typeof embed.key !== "string" || typeof embed.parent !== "string") return;
  await countWidgetEvent({ host, key: embed.key, widget: kind, parent: embed.parent, event }).catch(
    () => undefined,
  );
}

const HANDLE_RE = /^[A-Za-z0-9_-]{32}$/;

async function opened(
  req: HandleRequest,
): Promise<
  | { site: Site; channels: SiteFormChannel[]; settings: SiteFormSettings; hash: string }
  | SiteFormError
> {
  if (!authorised(req.workerToken)) refuse();
  requireBodyWithin(req, SITE_STEP_BODY_LIMIT);
  if (!HANDLE_RE.test(req.handle ?? "")) return "not_found";
  if (!(await limit(STEP_IP, visitorIp(req.forwardedFor)))) return "rate_limited";
  const site = await siteOf(req.host ?? "", req.siteAccess);
  if (!site) return "not_found";
  const settings = await withTenant(await getOrm(), { tenantID: site.tenantId }, readSettings);
  return {
    site,
    settings,
    channels: formChannels(settings.confirmBy, await smsReady(site.tenantId)),
    hash: sha(req.handle),
  };
}

export const confirmSiteForm = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/forms/confirm",
    sensitive: true,
    bodyLimit: 8192, // 2 × SITE_STEP_BODY_LIMIT
  },
  async (req: HandleRequest & { code: string }): Promise<SiteFormStepResult> =>
    guard(async () => {
      const o = await opened(req);
      if (typeof o === "string") return step(o);
      const k = key();
      if (!k) return step("form_off");
      const { site, channels, settings } = o;
      const orm = await getOrm();
      const now = new Date();
      type Check = { error: SiteFormError | null; row: Row | null; duplicate?: boolean };
      let claimedHash: string | null = null;
      const checked = await withTenant(
        orm,
        { tenantID: site.tenantId },
        async (em): Promise<Check> => {
          const r = await rowBy(em, "handle_hash", o.hash);
          if (!r) return { error: "expired", row: null };
          if (r.status === "sent") return { error: null, row: r, duplicate: true };
          // A confirm that already took this request (its code is spent, its reference given) is
          // handing it over: a second one at the same moment creates nothing (SI20).
          if (r.seq && !r.code_hash && !(r.paused_until && new Date(r.paused_until) > now))
            return { error: null, row: r, duplicate: true };
          if (new Date(r.expires_at) <= now) {
            await em.execute(
              `DELETE FROM site_form_requests WHERE tenant_id = ?::uuid AND id = ?::uuid`,
              [tid(em), r.id],
            );
            return { error: "expired", row: null };
          }
          if (r.paused_until && new Date(r.paused_until) > now) return { error: "paused", row: r };
          if (!r.code_hash || !r.code_expires_at || new Date(r.code_expires_at) <= now)
            return { error: "code_expired", row: r };
          const ok =
            /^\d{6}$/.test(req.code ?? "") && same(r.code_hash, codeHash(k, r.id, req.code));
          if (!ok) {
            r.tries += 1;
            if (r.tries >= SITE_FORM_TRIES) {
              r.paused_until = new Date(now.getTime() + SITE_FORM_PAUSE_MINUTES * 60_000);
              r.tries = 0;
              r.code_hash = null;
            }
            await em.execute(
              `UPDATE site_form_requests SET tries = ?, paused_until = ?, code_hash = ? WHERE tenant_id = ?::uuid AND id = ?::uuid`,
              [r.tries, r.paused_until, r.code_hash, tid(em), r.id],
            );
            return {
              error: r.paused_until && new Date(r.paused_until) > now ? "paused" : "code_wrong",
              row: r,
            };
          }
          if (!r.seq) {
            await em.execute(`SELECT pg_advisory_xact_lock(hashtext(?))`, [
              `site-form-seq|${tid(em)}|${r.kind}`,
            ]);
            const [n] = await em.execute<{ n: number }[]>(
              `SELECT COALESCE(max(seq), 0) + 1 AS n FROM site_form_requests WHERE tenant_id = ?::uuid AND kind = ?`,
              [tid(em), r.kind],
            );
            r.seq = Number(n?.n ?? 1);
            await em.execute(
              `UPDATE site_form_requests SET seq = ? WHERE tenant_id = ?::uuid AND id = ?::uuid`,
              [r.seq, tid(em), r.id],
            );
          }
          // The claim: the code is spent in this same transaction, so only one confirm goes on.
          claimedHash = r.code_hash;
          await em.execute(
            `UPDATE site_form_requests SET code_hash = NULL WHERE tenant_id = ?::uuid AND id = ?::uuid`,
            [tid(em), r.id],
          );
          r.code_hash = null;
          return { error: null, row: r };
        },
      );
      const r = checked.row;
      if (checked.error || !r)
        return step(checked.error ?? "expired", {
          handle: req.handle,
          view: r ? viewOf(r, channels) : null,
        });
      if (checked.duplicate)
        return step(null, { handle: req.handle, view: viewOf(r, channels, true) });

      // The hand-off (people, idempotent on the request id). A trial that started meanwhile is
      // still sent as a request: staff offer another time.
      const d = r.details!;
      const trialRef = refOf(site, "trials", r.choice.trial);
      const facts = trialRef ? await trialFacts(site, r.choice.trial) : null;
      const teamRef =
        (facts && facts !== "gone" ? facts.teamRef : null) ??
        refOf(site, "programmes", r.choice.programme);
      const branchRef = refOf(site, "branches", r.choice.branch);
      const reference = formReference(r.kind, r.seq!);
      const lead = await people
        .createWebsiteLead({
          tenantId: site.tenantId,
          requestId: r.id,
          kind: r.kind,
          contact: { name: d.name, email: d.email, phone: d.phone },
          childFirstName: d.childFirstName,
          ageBand: r.choice.ageBand ?? d.ageBand ?? null,
          message: d.message,
          sportKey: r.choice.sport,
          branchScopeId: branchRef?.startsWith("scp_") ? branchRef : null,
          trialEventId: trialRef,
          teamId: teamRef,
          mode: r.kind === "trial" ? settings.trialMode : "staff",
          keptPlaces: settings.keptPlaces,
          forWhom: (d.forWhom as "child" | "self" | null) ?? null,
          questionsKey: d.questionsKey ?? null,
          questionsVersion: d.questionsVersion ?? null,
          unverified: r.channel === "email" ? (d.phone ? ["phone"] : []) : d.email ? ["email"] : [],
          ...(d.consent ? { consentGiven: d.consent.given, consentAt: d.consent.at } : {}),
          answers: [
            ...(d.birthYear ? [{ label: "birth_year", value: String(d.birthYear) }] : []),
            ...(d.answers ?? []).map((a) => ({ label: a.id, value: a.value })),
          ],
          reference,
        })
        .catch(() => null);
      if (!lead) {
        // Not handed over: the code the family typed is good again, so they can try once more.
        await withTenant(orm, { tenantID: site.tenantId }, (em) =>
          em.execute(
            `UPDATE site_form_requests SET code_hash = ? WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'pending'`,
            [claimedHash, tid(em), r.id],
          ),
        );
        return step("unavailable", { handle: req.handle, view: viewOf(r, channels) });
      }
      r.status = "sent";
      r.outcome = lead.outcome;
      r.sent_at = now;
      await withTenant(orm, { tenantID: site.tenantId }, (em) =>
        em.execute(
          `UPDATE site_form_requests SET status = 'sent', outcome = ?, lead_id = ?, sent_at = ?, details = NULL,
             code_hash = NULL WHERE tenant_id = ?::uuid AND id = ?::uuid`,
          [lead.outcome, lead.leadId, now, tid(em), r.id],
        ),
      );
      // The family's copy: best effort, never fails the request.
      const item = facts && facts !== "gone" ? facts.item : null;
      const served = await siteExtrasFor(
        site.tenantId,
        (await publishedAtOf(site.tenantId)) ?? new Date(),
      ).catch(() => null);
      // The family's language, English where the catalogue has no words in it yet (a mail is never empty).
      const copy = familyCopy(r.locale, familyWords(served?.words.words, r.locale), {
        trial: served?.terms.trial ?? null,
        kind: r.kind,
        outcome: lead.outcome,
        academy: site.name,
        group: item ? textIn(item.label, r.locale, site.doc.defaultLocale) : null,
        place: item ? textIn(item.place, r.locale, site.doc.defaultLocale) : null,
        startsAt: item?.startsAt ?? null,
        reference,
      });
      await notifications
        .siteFormCopy({
          tenantId: site.tenantId,
          // Only to the contact the family proved with the code (the other was never verified).
          email: r.channel === "email" ? d.email : null,
          phone: r.channel === "sms" ? d.phone : null,
          locale: r.locale,
          title: copy.title,
          lines: copy.lines,
          url: `https://${(req.host ?? "").toLowerCase()}/`,
          key: r.id,
        })
        .catch(() => undefined);
      if (lead.outcome === "booked" && settings.coachEmail && trialRef && lead.trialBookingId)
        await notifications
          .siteFormCoachEmail({
            tenantId: site.tenantId,
            eventId: trialRef,
            reference,
            bookingId: lead.trialBookingId,
          })
          .catch(() => undefined);
      const scopePath = await withTenant(orm, { tenantID: site.tenantId }, rootPathOf);
      await recordSystemAudit(
        site.tenantId,
        {
          action: "site_form.sent",
          target: { type: "site_form_request", id: r.id, label: reference },
          changes: [
            { field: "kind", after: r.kind, class: "public" },
            { field: "outcome", after: lead.outcome, class: "public" },
            { field: "leadId", after: lead.leadId, class: "public" },
          ],
        },
        scopePath,
      );
      const host = (req.host ?? "").toLowerCase();
      await countFormStep(host, req.embed, r.kind, "sent");
      if (lead.outcome === "booked") await countFormStep(host, req.embed, r.kind, "confirmed");
      return step(null, { handle: req.handle, view: viewOf(r, channels) });
    }),
);

// --- resend and view ---------------------------------------------------------------------------------

export const resendSiteForm = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/forms/resend",
    sensitive: true,
    bodyLimit: 8192, // 2 × SITE_STEP_BODY_LIMIT
  },
  async (req: HandleRequest & { channel?: string | null }): Promise<SiteFormStepResult> =>
    guard(async () => {
      const o = await opened(req);
      if (typeof o === "string") return step(o);
      const k = key();
      if (!k) return step("form_off");
      const { site, channels } = o;
      const now = new Date();
      const res = await withTenant(await getOrm(), { tenantID: site.tenantId }, async (em) => {
        const r = await rowBy(em, "handle_hash", o.hash);
        if (!r || new Date(r.expires_at) <= now)
          return { error: "expired" as const, r: null, code: null };
        if (r.status === "sent") return { error: null, r, code: null };
        if (r.paused_until && new Date(r.paused_until) > now)
          return { error: "paused" as const, r, code: null };
        if (r.sends >= SITE_FORM_MAX_SENDS)
          return { error: "rate_limited" as const, r, code: null };
        const wanted = (["email", "sms"] as const).find((c) => c === req.channel);
        const switching = !!wanted && wanted !== r.channel;
        if (switching && (!channels.includes(wanted) || !r.contact_masks[wanted]))
          return { error: "invalid" as const, r, code: null };
        // The 60 second wait holds on a switch too: a code is never sent to a second number at once.
        if (r.resend_at && new Date(r.resend_at) > now)
          return { error: "resend_wait" as const, r, code: null };
        // A resend by text spends the same per-academy text allowance as a first send. It is
        // counted BEFORE the code rotates: at the cap the visitor's current code stays alive
        // (nothing rotated, nothing counted as a send) and the answer is rate_limited.
        const smsRule = smsRuleFor(resendChannel(r.channel, wanted));
        if (smsRule && !(await limit(smsRule, site.tenantId)))
          return { error: "rate_limited" as const, r, code: null };
        // The per-contact limit counts every number or address a code goes to, a switch included.
        const target = resendChannel(r.channel, wanted);
        const dest = target === "sms" ? r.details?.phone : r.details?.email;
        if (switching && dest && !(await limit(START_CONTACT, sha(dest))))
          return { error: "rate_limited" as const, r, code: null };
        if (switching) r.channel = wanted;
        return { error: null, r, code: await newCode(em, k, r, now) };
      });
      if (res.error || !res.r)
        return step(res.error ?? "expired", {
          handle: req.handle,
          view: res.r ? viewOf(res.r, channels) : null,
        });
      if (!res.code) return step(null, { handle: req.handle, view: viewOf(res.r, channels, true) });
      const d = res.r.details!;
      const to = res.r.channel === "sms" ? d.phone : d.email;
      if (!to || !(await sendCode(site, res.r, to, res.code)))
        return step("unavailable", { handle: req.handle, view: viewOf(res.r, channels) });
      return step(null, { handle: req.handle, view: viewOf(res.r, channels) });
    }),
);

export const viewSiteForm = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/forms/view",
    sensitive: true,
    bodyLimit: 8192, // 2 × SITE_STEP_BODY_LIMIT
  },
  async (req: HandleRequest): Promise<SiteFormStepResult> =>
    guard(async () => {
      const o = await opened(req);
      if (typeof o === "string") return step(o);
      const r = await withTenant(await getOrm(), { tenantID: o.site.tenantId }, (em) =>
        rowBy(em, "handle_hash", o.hash),
      );
      if (!r) return step("expired");
      const v = viewOf(r, o.channels);
      return step(v.status === "expired" ? "expired" : null, { handle: req.handle, view: v });
    }),
);

// --- console: the form settings (EditorForms) ------------------------------------------------------

export interface SiteFormProgrammeWire {
  ref: string;
  /** The academy's own words for it on the published site (default language). */
  label: string;
  place: string | null;
  /** Upcoming trial dates the site shows for it. */
  trialDates: number;
  full: boolean;
}

/** A staff member the notice can go to (name for the drawer only; never stored here). */
export interface SiteFormPersonWire {
  userId: string;
  name: string;
}

export interface SiteFormSettingsWire {
  settings: SiteFormSettings;
  smsReady: boolean;
  /** The verified text message provider's key (`unifonic`, `twilio`), or null. */
  smsProvider: string | null;
  programmes: SiteFormProgrammeWire[];
  /** The registration form is on (Settings, Forms): a Register form section needs it. */
  registerReady: boolean;
  /** EditorForms "Enrolment team · 3": the members who work leads (`leads.manage`). */
  team: SiteFormPersonWire[];
  /** "Add someone": staff who may get the notice (work leads, review registrations, edit the site). */
  people: SiteFormPersonWire[];
  updatedAt: string | null;
}

/** Permissions whose holders may get the staff notice. */
const NOTICE_PERMISSIONS = ["leads.manage", "registrations.review", "site.content.edit"] as const;

/** The enrolment team and the staff who can be added to the notice, with names (read per request). */
async function noticePeople(): Promise<{
  team: SiteFormPersonWire[];
  people: SiteFormPersonWire[];
}> {
  const holders = await Promise.all(
    NOTICE_PERMISSIONS.map((permission) =>
      iam
        .permissionHolders({ permission })
        .then((r) => r.holders.map((h) => h.userId))
        .catch(() => [] as string[]),
    ),
  );
  const ids = [...new Set(holders.flat())].slice(0, 200);
  if (!ids.length) return { team: [], people: [] };
  const contacts = await identity
    .contacts({ userIds: ids })
    .then((r) => r.contacts)
    .catch(() => []);
  return noticeLists(holders[0] ?? [], contacts);
}

/**
 * The team (holders of `leads.manage`) and everyone who may be added, named by the academy's own
 * active members only (pure; exported for tests). Sorted by name; a holder without a contact is
 * left out.
 */
export function noticeLists(
  team: readonly string[],
  contacts: readonly { userId: string; name: string }[],
): { team: SiteFormPersonWire[]; people: SiteFormPersonWire[] } {
  const byId = new Map(contacts.map((c) => [c.userId, { userId: c.userId, name: c.name }]));
  const all = [...byId.values()].sort((x, y) => x.name.localeCompare(y.name));
  return { team: team.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])), people: all };
}

async function editorCaller(): Promise<Caller> {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
  return a;
}

async function programmesOf(tenantId: string, em: EntityManager): Promise<SiteFormProgrammeWire[]> {
  const [row] = await em.execute<
    { published: SiteDocument | SiteDocumentV2 | null; data_salt: string | null }[]
  >(`SELECT published, data_salt FROM site_documents WHERE tenant_id = ?::uuid`, [tid(em)]);
  if (!row?.published || !row.data_salt || !isSiteV2(row.published)) return [];
  const doc = row.published;
  const site: Site = { tenantId, name: "", doc, salt: row.data_salt, timeZone: "UTC" };
  const progs = liveOf(doc, "programmes").flatMap((s) => s.items);
  if (!progs.length) return [];
  const trialRefs = liveOf(doc, "trials").flatMap((s) => s.items.map((c) => c.ref));
  const [data, teams] = await Promise.all([
    liveData(tenantId, doc, row.data_salt, "UTC").catch(() => null),
    trialRefs.length
      ? scheduling.siteTrialTeams({ tenantId, refs: trialRefs }).catch(() => ({ trials: [] }))
      : Promise.resolve({ trials: [] as { ref: string; teamRef: string }[] }),
  ]);
  const liveTrials = new Set(
    (data?.sections ?? [])
      .filter((s) => s.kind === "trials")
      .flatMap((s) => s.items.map((i) => i.key)),
  );
  const dates = new Map<string, number>();
  for (const t of teams.trials)
    if (liveTrials.has(publicKey(site.salt, t.ref)))
      dates.set(t.teamRef, (dates.get(t.teamRef) ?? 0) + 1);
  const avail = new Map(
    (data?.sections ?? [])
      .filter((s) => s.kind === "programmes")
      .flatMap((s) => s.items.map((i) => [i.key, i.availability] as const)),
  );
  const seen = new Set<string>();
  const words = (t: Record<string, string> | null | undefined) =>
    t ? (t[doc.defaultLocale] ?? Object.values(t)[0] ?? "") : "";
  return progs.flatMap((c) => {
    if (seen.has(c.ref)) return [];
    seen.add(c.ref);
    return [
      {
        ref: c.ref,
        label: words(c.label as Record<string, string>),
        place: words(c.place as Record<string, string> | null) || null,
        trialDates: dates.get(c.ref) ?? 0,
        full: avail.get(publicKey(site.salt, c.ref)) === "full",
      },
    ];
  });
}

export const siteFormSettings = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site/forms" },
  async (): Promise<SiteFormSettingsWire> =>
    guard(async () => {
      const a = await editorCaller();
      const out = await inTenant(a, async (em) => {
        const [r] = await em.execute<{ settings: unknown; updated_at: Date }[]>(
          `SELECT settings, updated_at FROM site_form_settings WHERE tenant_id = ?::uuid`,
          [tid(em)],
        );
        return {
          settings: normaliseFormSettings(r?.settings),
          updatedAt: iso(r?.updated_at ?? null),
          programmes: await programmesOf(a.tenantID, em),
        };
      });
      const [sms, who, registerReady] = await Promise.all([
        smsState(a.tenantID),
        noticePeople(),
        registrationFormReady(a.tenantID),
      ]);
      return { ...out, smsReady: sms.ready, smsProvider: sms.provider, registerReady, ...who };
    }),
);

export const saveSiteFormSettings = api(
  { expose: true, auth: true, method: "PUT", path: "/marketing/site/forms" },
  async (req: { settings: SiteFormSettings }): Promise<SiteFormSettingsWire> =>
    guard(async () => {
      const a = await editorCaller();
      const next = normaliseFormSettings(req.settings);
      for (const id of next.noticeUserIds) fromPublicId("user", id);
      if (next.noticeUserIds.length) {
        // Only this academy's staff who may get the notice (anything else is dropped, no echo).
        const known = new Set((await noticePeople()).people.map((p) => p.userId));
        if (known.size) next.noticeUserIds = next.noticeUserIds.filter((id) => known.has(id));
      }
      const before = await inTenant(a, async (em) => {
        const prev = await readSettings(em);
        await em.execute(
          `INSERT INTO site_form_settings (tenant_id, settings, updated_by, updated_at)
           VALUES (?::uuid, ?::jsonb, ?::uuid, now())
           ON CONFLICT (tenant_id) DO UPDATE SET settings = EXCLUDED.settings,
             updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [tid(em), JSON.stringify(next), fromPublicId("user", a.userID)],
        );
        return prev;
      });
      const changed = (Object.keys(next) as (keyof SiteFormSettings)[]).filter(
        (f) => JSON.stringify(before[f]) !== JSON.stringify(next[f]),
      );
      if (changed.length)
        await recordAudit(a, a.tenantID, {
          action: "site_forms.updated",
          scopePath: a.grantedPaths[0] ?? "academy",
          target: { type: "site_forms", id: a.tenantID, label: "Website forms" },
          changes: changed.map((f) => ({
            field: f,
            before: before[f],
            after: next[f],
            class: "public" as const,
          })),
        });
      return siteFormSettings();
    }),
);

// --- the sweep: expiry, the batched staff notice, old sent rows ----------------------------------

/** Sent requests keep only keys and masks; they answer "already sent" for 30 days, then go. */
const SENT_KEEP_DAYS = 30;

export const sweepSiteForms = api(
  { expose: false, method: "POST", path: "/internal/marketing/site-forms/sweep" },
  async (): Promise<{ expired: number; notices: number }> =>
    guard(async () => {
      const orm = await getOrm();
      let expired = 0;
      let notices = 0;
      for (const tenantId of await knownTenants()) {
        const r = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const t = tid(em);
          const gone = await em.execute<{ id: string }[]>(
            `DELETE FROM site_form_requests WHERE tenant_id = ?::uuid AND
               ((status = 'pending' AND expires_at < now()) OR
                (status = 'sent' AND sent_at < now() - make_interval(days => ?)))
             RETURNING id::text AS id`,
            [t, SENT_KEEP_DAYS],
          );
          const due = await em.execute<{ kind: SiteFormKind; n: number }[]>(
            `SELECT kind, count(*)::int AS n FROM site_form_requests
              WHERE tenant_id = ?::uuid AND status = 'sent' AND noticed_at IS NULL GROUP BY kind`,
            [t],
          );
          if (!due.length) return { gone: gone.length, notice: null };
          const [last] = await em.execute<{ at: Date | null }[]>(
            `SELECT max(noticed_at) AS at FROM site_form_requests WHERE tenant_id = ?::uuid`,
            [t],
          );
          if (
            last?.at &&
            Date.now() - new Date(last.at).getTime() < SITE_FORM_NOTICE_MINUTES * 60_000
          )
            return { gone: gone.length, notice: null };
          const settings = await readSettings(em);
          await em.execute(
            `UPDATE site_form_requests SET noticed_at = now()
              WHERE tenant_id = ?::uuid AND status = 'sent' AND noticed_at IS NULL`,
            [t],
          );
          const counts = { trial: 0, register: 0, enquiry: 0 };
          for (const d of due) counts[d.kind] = d.n;
          return { gone: gone.length, notice: settings.staffNotice ? { counts, settings } : null };
        });
        expired += r.gone;
        if (r.notice) {
          const res = await notifications
            .siteFormStaffNotice({
              tenantId,
              counts: r.notice.counts,
              team: r.notice.settings.noticeTeam,
              userIds: r.notice.settings.noticeUserIds,
              window: new Date(
                Math.floor(Date.now() / (SITE_FORM_NOTICE_MINUTES * 60_000)) *
                  SITE_FORM_NOTICE_MINUTES *
                  60_000,
              ).toISOString(),
            })
            .catch(() => ({ sent: 0 }));
          notices += res.sent;
        }
      }
      if (expired || notices) info("site forms swept", { expired, notices });
      return { expired, notices };
    }),
);

export const _sweepSiteForms = new CronJob("marketing-site-forms-sweep", {
  title: "Website forms: delete unconfirmed requests after 24 hours, batch the staff notice",
  every: "5m",
  endpoint: sweepSiteForms,
});
