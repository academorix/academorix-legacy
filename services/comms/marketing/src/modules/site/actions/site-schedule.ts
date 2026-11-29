import { randomBytes } from "node:crypto";

import {
  isSiteLocale,
  siteChangeCount,
  siteLocaleDir,
  siteChanges,
  sitePublishProblems,
  siteScheduleProblem,
  siteScheduleWall,
  staffDeclarationProblem,
  upgradeSite,
  withoutUnapprovedAiDrafts,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteScheduleFailure,
  type SiteScheduleStatus,
  type SiteScheduleViewWire,
  type SiteScheduleWire,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { config, iam, identity, notifications } from "~encore/clients";

import { requirePermission } from "../../../../../../lib/authz";
import { envConfig } from "../../../../../../lib/env-config";
import { coded, guard, withCode } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { authAs } from "../../../../../../lib/synthetic-auth";
import {
  recordAudit,
  recordSystemAudit,
  rootPathOf,
} from "../../marketing/functions/audit-publish";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { inTenant, me, namesOf, rootOf, type Caller } from "../../campaigns/services/shared";
import { placedAiDrafts } from "./site-assistant";
import { betaUnconfirmedLocales, requireBetaConfirmed } from "./site-language-reads";
import { requireQuotesApproved } from "./site-asks";
import { requireShareImagesAllowed } from "./site-images";
import { requireStaffDeclared, staffDeclaredIn } from "../services/site-coaches";
import { privacyPublished, requirePrivacyPolicy } from "./site-policies";
import { purgeSiteCache } from "../services/site-purge";
import { recheckChoices } from "./site-v2";
import { recordSiteVersion } from "../functions/site-version-store";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * Scheduled publishing (sites revamp, canvas EditorSchedule, 15 Nov 2026). A schedule publishes
 * the draft AS IT WAS when scheduled: the document is taken (and checked like a publish, as the
 * person who sets it) at that moment; later changes wait unless the person includes them, which
 * keeps the time.
 *
 *   GET    /marketing/site/v2/schedule               the waiting (or last) schedule, the drift, history
 *   PUT    /marketing/site/v2/schedule               set or move it (a whole minute, 2 min to 90 days)
 *   POST   /marketing/site/v2/schedule/include       take the current draft, same time
 *   DELETE /marketing/site/v2/schedule               cancel it (the toast offers Undo)
 *   POST   /marketing/site/v2/schedule/:id/restore   Undo cancel (while its time is still ahead)
 *
 * The minute cron publishes what is due: the document goes live with the redesigned renderer, a
 * version is kept (History) and the site cache is purged, exactly as a member's publish; a brand
 * staged in the editor is not applied by a schedule (assumed: the board shows the site only). It
 * does not run when the website was taken offline after scheduling ("offline") or when the
 * document no longer passes the publish checks ("error"); owners and admins are then emailed.
 * Unapproved AI drafts are left out, as by Publish (`withoutUnapprovedAiDrafts`). Owners and
 * admins (`site.content.edit`) behind `sites.builder`. Tenant from the session; the cron runs per
 * known academy. Audited with ids only.
 */

const SCHEDULE_ID = /^sps_[A-Za-z0-9_-]{12}$/;
const HISTORY = 5;

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

const json = (d: unknown) => JSON.stringify(d);

interface ScheduleRow {
  id: string;
  status: SiteScheduleStatus;
  run_at: Date;
  document: SiteDocumentV2;
  draft_version: number;
  changes: number;
  set_by: string;
  set_at: Date;
  ran_at: Date | null;
  failure: SiteScheduleFailure | null;
  emailed: boolean;
}

const COLUMNS = `id, status, run_at, document, draft_version, changes, set_by, set_at, ran_at,
  failure, emailed`;

interface SiteRow {
  draft: SiteDocument | SiteDocumentV2;
  published: SiteDocument | SiteDocumentV2 | null;
  version: number;
  published_at: Date | null;
}

async function readSite(em: EntityManager, lock = false): Promise<SiteRow | null> {
  const [r] = await em.execute<SiteRow[]>(
    `SELECT draft, published, version, published_at FROM site_documents
      WHERE tenant_id = ?::uuid${lock ? " FOR UPDATE" : ""}`,
    [tid(em)],
  );
  return r ?? null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

function wireOf(r: ScheduleRow, names: Map<string, string>): SiteScheduleWire {
  const by = toPublicId("user", r.set_by);
  return {
    id: r.id,
    status: r.status,
    runAt: new Date(r.run_at).toISOString(),
    draftVersion: r.draft_version,
    changes: r.changes,
    setAt: new Date(r.set_at).toISOString(),
    setBy: names.get(by) ?? null,
    setById: by,
    ranAt: iso(r.ran_at),
    failure: r.failure,
    emailed: r.emailed,
  };
}

async function viewOf(em: EntityManager): Promise<SiteScheduleViewWire> {
  const rows = await em.execute<ScheduleRow[]>(
    `SELECT ${COLUMNS} FROM site_publish_schedules WHERE tenant_id = ?::uuid
      ORDER BY set_at DESC LIMIT ?`,
    [tid(em), HISTORY],
  );
  const [waiting] = await em.execute<ScheduleRow[]>(
    `SELECT ${COLUMNS} FROM site_publish_schedules
      WHERE tenant_id = ?::uuid AND status = 'scheduled'`,
    [tid(em)],
  );
  let drift = 0;
  if (waiting) {
    const site = await readSite(em);
    if (site)
      drift = siteChangeCount(siteChanges(upgradeSite(waiting.document), upgradeSite(site.draft)));
  }
  const all = waiting && !rows.some((r) => r.id === waiting.id) ? [waiting, ...rows] : rows;
  const names = await namesOf(all.map((r) => toPublicId("user", r.set_by)));
  return {
    schedule: waiting ? wireOf(waiting, names) : rows[0] ? wireOf(rows[0], names) : null,
    drift,
    history: rows.map((r) => wireOf(r, names)),
  };
}

const changed = () =>
  coded.aborted(
    "marketing_website_changed_reload_and_try_again",
    "The website changed — reload and try again",
  );

/**
 * The document a schedule publishes, checked now like a publish (as the caller): saved, the
 * version the editor holds, safety and completeness, every choice re-checked; unapproved AI drafts
 * left out. Read only.
 */
async function snapshot(
  a: Caller,
  version: number,
): Promise<{ doc: SiteDocumentV2; changes: number; version: number }> {
  const { site, placed } = await inTenant(a, async (em) => ({
    site: await readSite(em),
    placed: await placedAiDrafts(em),
  }));
  if (!site)
    throw coded.failedPrecondition(
      "marketing_save_website_before_publishing_it",
      "Save the website before publishing it",
    );
  if (site.version !== version) throw changed();
  // A site goes live only with a published privacy policy, so a schedule can't be set without one.
  await requirePrivacyPolicy(a);
  const draft = upgradeSite(site.draft);
  const problems = sitePublishProblems(draft);
  if (problems.length)
    throw withCode(
      APIError.failedPrecondition(problems[0]!).withDetails({ problems: problems.slice(0, 20) }),
      "marketing_site_not_allowed_now",
    );
  // The same Beta rule as a publish now: a schedule can't be set for a site that would be refused.
  await requireBetaConfirmed(draft);
  await recheckChoices(draft, draft);
  const doc = withoutUnapprovedAiDrafts(draft, placed);
  // The same staff declaration gate as a publish now (a Coaches section that lists staff).
  await inTenant(a, async (em) => {
    await requireStaffDeclared(doc, em);
    await requireQuotesApproved(doc, em);
    await requireShareImagesAllowed(doc, em);
  });
  const live = site.published ? upgradeSite(site.published) : null;
  return { doc, changes: siteChangeCount(siteChanges(live, doc)), version };
}

async function audit(a: Caller, action: string, id: string, key: string, at?: string) {
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "site_schedule", id, label: "Scheduled publish" },
    changes: at ? [{ field: "runAt", before: null, after: at, class: "public" }] : [],
    idempotencyKey: `${key}:${action}`,
  });
}

/** `GET /marketing/site/v2/schedule` */
export const siteSchedule = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site/v2/schedule" },
  async (): Promise<SiteScheduleViewWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return inTenant(a, viewOf);
    }),
);

interface SetScheduleRequest extends Idem {
  /** ISO instant, a whole minute (the console turns Dubai date + time into it). */
  runAt: string;
  /** The draft version the editor holds. */
  version: number;
}

/** `PUT /marketing/site/v2/schedule` — set the time, or move a waiting schedule. */
export const setSiteSchedule = api(
  { expose: true, auth: true, method: "PUT", path: "/marketing/site/v2/schedule" },
  async (req: SetScheduleRequest): Promise<SiteScheduleViewWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const at = new Date(req.runAt);
      const problem = siteScheduleProblem(at);
      if (problem) throw coded.invalidArgument("marketing_schedule_time", problem);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setSiteSchedule",
          key: req.idempotencyKey,
        },
        async () => {
          const snap = await snapshot(a, req.version);
          const id = await inTenant(a, async (em) => {
            const [moved] = await em.execute<{ id: string }[]>(
              `UPDATE site_publish_schedules
                  SET run_at = ?, document = ?::jsonb, draft_version = ?, changes = ?,
                      set_by = ?::uuid, set_at = now()
                WHERE tenant_id = ?::uuid AND status = 'scheduled' RETURNING id`,
              [
                at,
                json(snap.doc),
                snap.version,
                snap.changes,
                fromPublicId("user", a.userID),
                tid(em),
              ],
            );
            if (moved) return moved.id;
            const [r] = await em.execute<{ id: string }[]>(
              `INSERT INTO site_publish_schedules
                 (tenant_id, id, status, run_at, document, draft_version, changes, set_by)
               VALUES (?::uuid, ?, 'scheduled', ?, ?::jsonb, ?, ?, ?::uuid) RETURNING id`,
              [
                tid(em),
                `sps_${randomBytes(9).toString("base64url")}`,
                at,
                json(snap.doc),
                snap.version,
                snap.changes,
                fromPublicId("user", a.userID),
              ],
            );
            return r!.id;
          });
          await audit(a, "site.publish_scheduled", id, req.idempotencyKey, at.toISOString());
          return inTenant(a, viewOf);
        },
      );
    }),
);

/** `POST /marketing/site/v2/schedule/include` — "Include them": the current draft, same time. */
export const includeInSiteSchedule = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/site/v2/schedule/include" },
  async (req: Idem & { version: number }): Promise<SiteScheduleViewWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "includeInSiteSchedule",
          key: req.idempotencyKey,
        },
        async () => {
          const snap = await snapshot(a, req.version);
          const id = await inTenant(a, async (em) => {
            const [r] = await em.execute<{ id: string }[]>(
              `UPDATE site_publish_schedules
                  SET document = ?::jsonb, draft_version = ?, changes = ?,
                      set_by = ?::uuid, set_at = now()
                WHERE tenant_id = ?::uuid AND status = 'scheduled' RETURNING id`,
              [json(snap.doc), snap.version, snap.changes, fromPublicId("user", a.userID), tid(em)],
            );
            if (!r)
              throw coded.failedPrecondition(
                "marketing_no_schedule_waiting",
                "No publish is scheduled",
              );
            return r.id;
          });
          await audit(a, "site.publish_schedule_updated", id, req.idempotencyKey);
          return inTenant(a, viewOf);
        },
      );
    }),
);

/** `DELETE /marketing/site/v2/schedule` — cancel the waiting schedule. */
export const cancelSiteSchedule = api(
  { expose: true, auth: true, method: "DELETE", path: "/marketing/site/v2/schedule" },
  async (req: Idem): Promise<SiteScheduleViewWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelSiteSchedule",
          key: req.idempotencyKey,
        },
        async () => {
          const id = await inTenant(a, async (em) => {
            const [r] = await em.execute<{ id: string }[]>(
              `UPDATE site_publish_schedules SET status = 'cancelled'
                WHERE tenant_id = ?::uuid AND status = 'scheduled' RETURNING id`,
              [tid(em)],
            );
            if (!r)
              throw coded.failedPrecondition(
                "marketing_no_schedule_waiting",
                "No publish is scheduled",
              );
            return r.id;
          });
          await audit(a, "site.publish_schedule_cancelled", id, req.idempotencyKey);
          return inTenant(a, viewOf);
        },
      );
    }),
);

/** `POST /marketing/site/v2/schedule/:id/restore` — "Undo cancel". */
export const restoreSiteSchedule = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/site/v2/schedule/:id/restore" },
  async (req: Idem & { id: string }): Promise<SiteScheduleViewWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (!SCHEDULE_ID.test(req.id))
        throw coded.notFound("marketing_schedule_not_found", "That schedule isn't there any more");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "restoreSiteSchedule",
          key: req.idempotencyKey,
        },
        async () => {
          await inTenant(a, async (em) => {
            const [waiting] = await em.execute<{ id: string }[]>(
              `SELECT id FROM site_publish_schedules
                WHERE tenant_id = ?::uuid AND status = 'scheduled'`,
              [tid(em)],
            );
            if (waiting)
              throw coded.failedPrecondition(
                "marketing_schedule_already_waiting",
                "Another publish is already scheduled",
              );
            const [r] = await em.execute<{ id: string }[]>(
              `UPDATE site_publish_schedules SET status = 'scheduled'
                WHERE tenant_id = ?::uuid AND id = ? AND status = 'cancelled'
                  AND run_at > now() + interval '1 minute'
                RETURNING id`,
              [tid(em), req.id],
            );
            if (!r)
              throw coded.failedPrecondition(
                "marketing_schedule_cannot_come_back",
                "That schedule can't come back: its time has passed",
              );
          });
          await audit(a, "site.publish_schedule_restored", req.id, req.idempotencyKey);
          return inTenant(a, viewOf);
        },
      );
    }),
);

// --- the runner ------------------------------------------------------------------------------

type RunOutcome = { id: string; outcome: "published" | SiteScheduleFailure; runAt: Date };

/**
 * Whether the schedule's setter may still publish this academy's site and the Website editor is on
 * (`site.content.edit` held now, `sites.builder` on). Read from iam and config as the academy; a
 * failed read throws, so a flaky answer never fails or publishes a schedule.
 */
async function setterMayPublish(tenantId: string, setBy: string): Promise<boolean> {
  const authData = authAs({ tenantID: tenantId, name: "Marketing" });
  // The same test as the set-time gate (`requirePermission(a, "site.content.edit", null)`): built-in
  // roles, custom roles and direct grants, unconditional anywhere in the academy.
  const [{ on }, { userIds }] = await Promise.all([
    config.capabilityFlag({ key: "sites.builder" }, { authData }),
    iam.effectiveHolders({ permission: "site.content.edit" }, { authData }),
  ]);
  const setter = toPublicId("user", setBy);
  return on && userIds.includes(setter);
}

/**
 * Publish one academy's due schedule, if any (exported for the test). One transaction: the
 * schedule is claimed (so two runs never publish twice), the site row locked, the document made
 * live, a version kept. Never throws for a schedule that can't run: it is marked failed.
 */
export async function runDueSchedule(
  tenantId: string,
  now = new Date(),
): Promise<RunOutcome | null> {
  const orm = await getOrm();
  // Before the claim: is there one due, and do the person and the builder flag still allow it? The
  // answers come from other services, so they are read outside the transaction; an answer that can't
  // be had throws, and the schedule stays due for the next minute's pass.
  const [peek] = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ set_by: string }[]>(
      `SELECT set_by::text AS set_by FROM site_publish_schedules
        WHERE tenant_id = ?::uuid AND status = 'scheduled' AND run_at <= ? LIMIT 1`,
      [tid(em), now],
    ),
  );
  if (!peek) return null;
  const mayRun = await setterMayPublish(tenantId, peek.set_by);
  const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [due] = await em.execute<ScheduleRow[]>(
      `SELECT ${COLUMNS} FROM site_publish_schedules
        WHERE tenant_id = ?::uuid AND status = 'scheduled' AND run_at <= ?
        FOR UPDATE SKIP LOCKED`,
      [tid(em), now],
    );
    if (!due) return null;
    const fail = async (failure: SiteScheduleFailure): Promise<RunOutcome> => {
      await em.execute(
        `UPDATE site_publish_schedules SET status = 'failed', failure = ?, ran_at = now()
          WHERE tenant_id = ?::uuid AND id = ?`,
        [failure, tid(em), due.id],
      );
      return { id: due.id, outcome: failure, runAt: new Date(due.run_at) };
    };
    const site = await readSite(em, true);
    if (!site) return fail("error");
    // The person who set it no longer may publish here, or the Website editor is off: nothing goes
    // live (the answer is for the schedule peeked above; a different one claimed since is checked
    // again by the next pass).
    if (!mayRun || peek.set_by !== due.set_by) return fail("error");
    // The site changed after the schedule was set (published, reverted or taken down): a stale page
    // never goes back over a correction or a take-down.
    if (site.published_at && new Date(site.published_at).getTime() > new Date(due.set_at).getTime())
      return fail(site.published ? "error" : "offline");
    const doc = upgradeSite(due.document);
    if (sitePublishProblems(doc).length) return fail("error");
    // A Beta language turned on without confirmation (or the record taken back since): nothing goes live.
    if ((await betaUnconfirmedLocales(doc)).length) return fail("error");
    // The privacy policy was withdrawn since the schedule was set: nothing goes live.
    if (!(await privacyPublished(em))) return fail("error");
    // A site that shows staff goes live only with the academy's staff declaration.
    if (staffDeclarationProblem(doc, await staffDeclaredIn(em))) return fail("error");
    // A quote whose guardian took the yes back (or whose words changed) does not go live either.
    try {
      await requireQuotesApproved(doc, em);
      // A share picture that was removed since, or now shows people, does not go live either.
      await requireShareImagesAllowed(doc, em);
    } catch {
      return fail("error");
    }
    await em.execute(
      `UPDATE site_documents
          SET published = ?::jsonb, published_renderer = 'v2',
              classic_published = CASE
                WHEN published IS NOT NULL AND published->>'schema' IS NULL THEN published
                ELSE classic_published END,
              data_salt = COALESCE(data_salt, ?),
              published_by = ?::uuid, published_at = now(), draft_editors = '{}'
        WHERE tenant_id = ?::uuid`,
      [json(doc), randomBytes(24).toString("base64url"), due.set_by, tid(em)],
    );
    await recordSiteVersion(em, {
      document: doc,
      previous: site.published,
      draftVersion: due.draft_version,
      publishedBy: due.set_by,
    });
    await em.execute(
      `UPDATE site_publish_schedules SET status = 'published', ran_at = now()
        WHERE tenant_id = ?::uuid AND id = ?`,
      [tid(em), due.id],
    );
    return { id: due.id, outcome: "published" as const, runAt: new Date(due.run_at) };
  });
  if (!out) return null;
  const scopePath = await withTenant(orm, { tenantID: tenantId }, rootPathOf);
  await recordSystemAudit(
    tenantId,
    {
      action: out.outcome === "published" ? "site.published" : "site.publish_schedule_failed",
      target: { type: "site_schedule", id: out.id, label: "Scheduled publish" },
      changes: [{ field: "outcome", before: "scheduled", after: out.outcome, class: "public" }],
      idempotencyKey: `site-schedule:${out.id}`,
    },
    scopePath,
  );
  if (out.outcome === "published") await purgeSiteCache(tenantId);
  else if (await emailFailure(tenantId, out)) {
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE site_publish_schedules SET emailed = true WHERE tenant_id = ?::uuid AND id = ?`,
        [tid(em), out.id],
      ),
    );
  }
  return out;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The failure email's words, per language (the console notice says the same). Pure; tested. */
export function failureEmail(
  locale: string,
  failure: SiteScheduleFailure,
  time: string,
): { subject: string; body: string; action: string } {
  if (locale === "ar")
    return {
      subject: "لم يُنفَّذ النشر المجدول",
      body:
        failure === "offline"
          ? `في الساعة ${time} كان الموقع غير متاح، لذلك لم يُنشر شيء. مسودتك محفوظة.`
          : `في الساعة ${time} تعذّر تنفيذ النشر المجدول، لذلك لم يُنشر شيء. مسودتك محفوظة.`,
      action: "افتح محرّر الموقع",
    };
  if (locale === "ru")
    return {
      subject: "Запланированная публикация не выполнена",
      body:
        failure === "offline"
          ? `В ${time} сайт был отключён, поэтому ничего не опубликовано. Ваш черновик сохранён.`
          : `В ${time} запланированная публикация не выполнилась, поэтому ничего не опубликовано. Ваш черновик сохранён.`,
      action: "Открыть редактор сайта",
    };
  return {
    subject: "Scheduled publish didn't run",
    body:
      failure === "offline"
        ? `At ${time} the website was offline, so nothing was published. Your draft is safe.`
        : `At ${time} the scheduled publish couldn't run, so nothing was published. Your draft is safe.`,
    action: "Open the Website editor",
  };
}

/** Owners and admins get the notice by email (best effort). True when at least one was sent. */
async function emailFailure(tenantId: string, out: RunOutcome): Promise<boolean> {
  if (out.outcome === "published") return false;
  try {
    const authData = authAs({ tenantID: tenantId, name: "Marketing" });
    // Whoever may edit and publish the website now (the same test as the set-time gate).
    const { userIds } = await iam.effectiveHolders(
      { permission: "site.content.edit" },
      { authData },
    );
    const ids = [...new Set(userIds)];
    if (!ids.length) return false;
    const { contacts } = await identity.contacts({ userIds: ids }, { authData });
    const link = `${envConfig().consoleUrl.replace(/\/+$/, "")}/website`;
    const time = siteScheduleWall(out.runAt).time;
    let sent = 0;
    for (const c of contacts) {
      const w = failureEmail(c.locale ?? "en", out.outcome, time);
      const dir = isSiteLocale(c.locale) && siteLocaleDir(c.locale) === "rtl" ? "rtl" : "ltr";
      const r = await notifications.sendTransactionalEmail({
        to: c.email,
        subject: w.subject,
        text: `${w.body}\n\n${w.action}: ${link}`,
        html: `<div dir="${dir}"><p>${esc(w.body)}</p><p><a href="${esc(link)}">${esc(w.action)}</a></p></div>`,
        idempotencyKey: `site-schedule-failed:${out.id}:${c.userId}`,
      });
      if (r.status === "sent") sent++;
    }
    return sent > 0;
  } catch (e) {
    warn("site schedule: failure email not sent", {
      tenant: tenantId,
      error: e instanceof Error ? e.name : "unknown",
    });
    return false;
  }
}

/** Academies read per page of the due-row query (finding 87). */
export const DUE_PAGE = 100;

/**
 * The academies whose schedule is due at `now`, one page after `after` (a cursor on
 * `(run_at, tenant)`), from `site_schedule_due` (migration 39: kept by a trigger on
 * `site_publish_schedules`, one row per academy with a waiting schedule, with its time). Exported
 * for the test.
 */
export async function dueScheduleTenants(
  now: Date,
  after: { runAt: Date; tenantId: string } | null,
  limit = DUE_PAGE,
): Promise<{ tenantId: string; runAt: Date }[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    // guard-queries: global site_schedule_due lists the academies with a due schedule (ids and a time only).
    em.execute<{ tenant_id: string; run_at: Date }[]>(
      after
        ? `SELECT tenant_id::text AS tenant_id, run_at FROM site_schedule_due
            WHERE run_at <= ? AND (run_at, tenant_id) > (?::timestamptz, ?::uuid)
            ORDER BY run_at, tenant_id LIMIT ?`
        : `SELECT tenant_id::text AS tenant_id, run_at FROM site_schedule_due
            WHERE run_at <= ? ORDER BY run_at, tenant_id LIMIT ?`,
      after ? [now, after.runAt, after.tenantId, limit] : [now, limit],
    ),
  );
  return rows.map((r) => ({
    tenantId: toPublicId("tenant", r.tenant_id),
    runAt: new Date(r.run_at),
  }));
}

/**
 * Puts back the `site_schedule_due` row of every academy with a waiting schedule (follow-up 18). A
 * restore, a bulk load or a session that skipped the trigger leaves a schedule the minute runner would
 * never see: it would sit "scheduled" and never run and never fail. Idempotent; counts the rows it
 * fixed. The one statement that reads schedules across academies, under the migration bypass on purpose.
 */
export async function reconcileScheduleDue(): Promise<number> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
    const r = await em.execute<{ n: number }[]>(
      `WITH i AS (
         INSERT INTO site_schedule_due (tenant_id, run_at)
         SELECT tenant_id, run_at FROM site_publish_schedules WHERE status = 'scheduled'
         ON CONFLICT (tenant_id) DO UPDATE SET run_at = EXCLUDED.run_at
           WHERE site_schedule_due.run_at IS DISTINCT FROM EXCLUDED.run_at
         RETURNING 1)
       SELECT count(*)::int AS n FROM i`,
    );
    return r[0]?.n ?? 0;
  });
}

/**
 * Internal: one pass over the academies that have a schedule due now, in pages with a cursor (no
 * walk over every academy). An academy whose run fails stays due and is tried again next minute; the
 * cursor moves past it so one failing academy never holds the pass.
 */
export const runSiteSchedules = api(
  { expose: false, method: "POST", path: "/internal/marketing/site-schedules/run" },
  async (): Promise<{ ran: number }> => {
    let ran = 0;
    const now = new Date();
    // Once an hour, before the pass: a due row that went missing is put back (it would never run).
    if (now.getUTCMinutes() === 0)
      await reconcileScheduleDue().catch((e) =>
        error("site schedule: the due-row reconcile failed", {
          error: e instanceof Error ? e.message : "unknown",
        }),
      );
    let after: { runAt: Date; tenantId: string } | null = null;
    for (;;) {
      const page: { tenantId: string; runAt: Date }[] = await dueScheduleTenants(now, after);
      for (const { tenantId } of page)
        try {
          if (await runDueSchedule(tenantId, now)) ran++;
        } catch (e) {
          error("site schedule: run failed for an academy", {
            tenant: tenantId,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      const last = page[page.length - 1];
      if (!last || page.length < DUE_PAGE) break;
      after = { runAt: last.runAt, tenantId: fromPublicId("tenant", last.tenantId) };
    }
    return { ran };
  },
);

export const _siteSchedules = new CronJob("marketing-site-schedules", {
  title: "Website: publish what was scheduled for now",
  every: "1m",
  endpoint: runSiteSchedules,
});
