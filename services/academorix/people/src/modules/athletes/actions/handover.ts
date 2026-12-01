import {
  handoverStage,
  isGuardianShareArea,
  sharedLinkOf,
  type GuardianShareArea,
  type IsoDate,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";

import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { loadViewer } from "../services/access.service";
import { recordAudit, recordSystemAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  afterGuardianLinked,
  liveAthlete,
  lockAthletesInOrder,
  publishAthleteUpdated,
  retryOnDeadlock,
} from "../services/core.service";
import {
  AthleteHandoverRow,
  AthleteRow,
  GuardianLinkRow,
  GuardianRow,
} from "../../../database/entities/entities";
import { athleteHandedOver } from "../../../infra/topics";
import { dropFromInvites } from "../../family_invites/actions/invites.action";
import { getOrm } from "../../../database/orm";
import {
  academyToday,
  athleteRef,
  hasLeft,
  ownLoginGate,
  requireOwnLogin,
  tenantRef,
  userRef,
} from "./own-login-gate";
import { localesOf, notifyAll, refuseOnBehalf, type NoticeIntent } from "./own-login-accept";
import { releaseAwaitingAtEighteen } from "./own-login-invites";
import { selfLoginOf } from "../functions/self-access.function";

/*
 * The 18th-birthday handover (ACA-2775, legal v2.2 T04 / ACA-2550). A job runs every hour and acts
 * once per athlete on the academy's own calendar day (its first region's zone, else its country's):
 *
 *   - 30 days before the 18th birthday (any day from 30 to 1 days out): the athlete (when they have
 *     their own login) and their active guardians are told what changes; a guardian of an athlete
 *     with no login yet is asked to send them one (the record holds no address of the athlete's);
 *   - on the day (or the first run after it): every guardian link becomes `former` (no default
 *     access: only `active` reaches the record, access.ts), each former guardian goes out as
 *     `guardian-linked` `unlinked` so every service's read model forgets them, `athlete-handed-over`
 *     tells messaging to end the guardian copy on the athlete's threads, an own-login invite still
 *     waiting for a guardian's yes goes out without it, and the athlete and the former guardians are
 *     told. The athlete now decides their consents (safety core.ts `requireConsentDecider`) and may
 *     give a former guardian payments or everything back (`shareWithFormerGuardian`).
 *
 * One row per athlete and stage in `athlete_handovers` (primary key) makes the job idempotent: a
 * rerun inserts nothing and changes nothing; a run that died after its commit finishes the notices
 * and events on the next run (`completed_at` is set only after they went out, each with a stable
 * dedupe key). An athlete with no guardian (an adult who joined on their own) is recorded silently.
 *
 * Threat model (HIGH, children's data and consent): a guardian keeps reading an adult's record
 * (every link flips in one transaction with the athlete row locked; every read model is told; a
 * staff-added link on a handed-over athlete starts `former`, core.ts `linkGuardian`); a second run or
 * a retried delivery tells someone twice or flips a re-shared guardian back (the stage row is the
 * guard; the flip runs only when the `handed_over` row is first inserted); one academy's run reads or
 * changes another's athletes (each academy runs inside withTenant under RLS ENABLE + FORCE; the walk
 * over academies reads tenant ids only); someone other than the athlete re-shares (only the athlete's
 * own login, in their own session, on their own record, after their own handover); a notice leaks
 * another child's details (each notice names only that athlete's first name, to that athlete and
 * their own guardians). Behind `identity.athleteOwnLogin` (own-login-gate.ts): off, and the job
 * does nothing.
 */

/** How many days ahead the walk looks (the 30-day notice plus a day for zones ahead of UTC). */
const AHEAD_DAYS = 32;
/** Academies per run and athletes per academy per run (the next hourly run takes the rest). */
const MAX_TENANTS = 200;
const MAX_ATHLETES = 500;

type Lang = "en" | "ar" | "ru";
type Notice = { title: string; body: string };

const NOTICE: Record<
  Lang,
  {
    soonSelf: () => Notice;
    soonGuardian: (child: string, hasLogin: boolean) => Notice;
    doneSelf: () => Notice;
    doneGuardian: (child: string) => Notice;
    shared: (child: string, area: GuardianShareArea | null) => Notice;
  }
> = {
  en: {
    soonSelf: () => ({
      title: "You turn 18 soon",
      body: "On your 18th birthday you take over your account: you decide your consents and what your guardians can see.",
    }),
    soonGuardian: (child, hasLogin) => ({
      title: `${child} turns 18 soon`,
      body: hasLogin
        ? `On ${child}'s 18th birthday they take over their account. You stop seeing it unless they share it with you.`
        : `On ${child}'s 18th birthday they take over their account. Send them their own login now so nothing is missed.`,
    }),
    doneSelf: () => ({
      title: "Your account is yours",
      body: "You're 18: you now decide your consents, and your guardians see nothing unless you share it. Review it in Settings.",
    }),
    doneGuardian: (child) => ({
      title: `${child} is 18`,
      body: `${child} now manages their own account. You no longer see it unless they share it with you.`,
    }),
    shared: (child, area) => ({
      title: area ? `${child} shared with you` : `${child} stopped sharing`,
      body:
        area === "everything"
          ? `${child} shared their account with you again.`
          : area === "payments"
            ? `${child} lets you pay their fees and bookings.`
            : `${child} no longer shares their account with you.`,
    }),
  },
  ar: {
    soonSelf: () => ({
      title: "ستبلغ 18 عامًا قريبًا",
      body: "في عيد ميلادك الثامن عشر تتولى حسابك بنفسك: تقرر موافقاتك وما يراه أولياء أمرك.",
    }),
    soonGuardian: (child, hasLogin) => ({
      title: `سيبلغ ${child} 18 عامًا قريبًا`,
      body: hasLogin
        ? `في عيد ميلاد ${child} الثامن عشر يتولى حسابه بنفسه، ولن تراه إلا إذا شاركه معك.`
        : `في عيد ميلاد ${child} الثامن عشر يتولى حسابه بنفسه. أرسل له دعوة إلى حساب خاص به الآن حتى لا يفوته شيء.`,
    }),
    doneSelf: () => ({
      title: "حسابك أصبح لك",
      body: "بلغت 18 عامًا: تقرر موافقاتك بنفسك، ولا يرى أولياء أمرك شيئًا إلا ما تشاركه. راجع ذلك في الإعدادات.",
    }),
    doneGuardian: (child) => ({
      title: `بلغ ${child} 18 عامًا`,
      body: `أصبح ${child} يدير حسابه بنفسه، ولن تراه إلا إذا شاركه معك.`,
    }),
    shared: (child, area) => ({
      title: area ? `شارك ${child} معك` : `أوقف ${child} المشاركة`,
      body:
        area === "everything"
          ? `شارك ${child} حسابه معك من جديد.`
          : area === "payments"
            ? `يسمح لك ${child} بدفع رسومه وحجوزاته.`
            : `لم يعد ${child} يشارك حسابه معك.`,
    }),
  },
  ru: {
    soonSelf: () => ({
      title: "Скоро вам 18",
      body: "В день 18-летия вы сами управляете учётной записью: решаете о согласиях и о том, что видят опекуны.",
    }),
    soonGuardian: (child, hasLogin) => ({
      title: `${child} скоро исполнится 18`,
      body: hasLogin
        ? `В день 18-летия ${child} начнёт сам управлять учётной записью. Вы перестанете её видеть, если он не поделится.`
        : `В день 18-летия ${child} начнёт сам управлять учётной записью. Отправьте ему личный вход сейчас, чтобы ничего не пропустить.`,
    }),
    doneSelf: () => ({
      title: "Учётная запись теперь ваша",
      body: "Вам 18: вы сами решаете о согласиях, а опекуны ничего не видят, пока вы не поделитесь. Проверьте в настройках.",
    }),
    doneGuardian: (child) => ({
      title: `${child} исполнилось 18`,
      body: `${child} теперь сам управляет учётной записью. Вы её больше не видите, если он не поделится.`,
    }),
    shared: (child, area) => ({
      title: area ? `${child} поделился с вами` : `${child} больше не делится`,
      body:
        area === "everything"
          ? `${child} снова открыл вам доступ к учётной записи.`
          : area === "payments"
            ? `${child} разрешает вам оплачивать его взносы и записи.`
            : `${child} больше не делится с вами учётной записью.`,
    }),
  },
};

// --- the job -----------------------------------------------------------------------------------------

export interface HandoverRun {
  tenants: number;
  noticed: number;
  handedOver: number;
}

/** Every academy with an athlete near or past 18 and not handed over (ids only, global read). */
async function handoverTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM athletes_handover_tenants(?::int, ?::int)`,
      [AHEAD_DAYS, MAX_TENANTS],
    ),
  );
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** One run over every academy that has work; each academy on its own day. */
export async function runHandover(now: Date = new Date()): Promise<HandoverRun> {
  const out: HandoverRun = { tenants: 0, noticed: 0, handedOver: 0 };
  if (!(await ownLoginGate.flag())) return out;
  for (const tenantId of await handoverTenants()) {
    try {
      const r = await handoverTenant(tenantId, now);
      out.tenants += 1;
      out.noticed += r.noticed;
      out.handedOver += r.handedOver;
    } catch (e) {
      error("athlete handover failed for an academy", {
        tenant: tenantId,
        error: e instanceof Error ? e.name : "error",
      });
    }
  }
  return out;
}

/**
 * One academy on its own day: notices for athletes 1 to 30 days before 18, the handover for those
 * who are 18, and the unfinished notices of an earlier run. Idempotent.
 */
export async function handoverTenant(
  tenantId: string,
  now: Date = new Date(),
): Promise<{ noticed: number; handedOver: number }> {
  const today = await academyToday(tenantId, now);
  const orm = await getOrm();
  const { candidates, unfinished } = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    candidates: await em.execute<{ id: string; dob: string }[]>(
      `SELECT a.id::text AS id, a.date_of_birth::text AS dob FROM athletes a
        WHERE a.tenant_id = ?::uuid AND a.status NOT IN ('archived', 'left')
          AND a.date_of_birth <= (?::date + ?::int) - interval '18 years'
          AND NOT EXISTS (SELECT 1 FROM athlete_handovers h
                           WHERE h.athlete_id = a.id AND h.stage = 'handed_over')
        ORDER BY a.date_of_birth, a.id LIMIT ?::int`,
      [fromPublicId("tenant", tenantId), today, AHEAD_DAYS, MAX_ATHLETES],
    ),
    unfinished: await em.find(AthleteHandoverRow, { completedAt: null }, { limit: MAX_ATHLETES }),
  }));
  let noticed = 0;
  let handedOver = 0;
  for (const c of candidates) {
    const athleteId = toPublicId("athlete", c.id);
    const stage = handoverStage(c.dob, today);
    if (stage === "notice" && (await recordStage(tenantId, athleteId, "notice", today)))
      noticed += 1;
    if (stage === "due" && (await handOver(tenantId, athleteId, today))) handedOver += 1;
  }
  // Finish what this run or an earlier one committed but did not tell yet.
  const pending = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(AthleteHandoverRow, { completedAt: null }, { limit: MAX_ATHLETES }),
  );
  const seen = new Set<string>();
  for (const row of [...unfinished, ...pending]) {
    const key = `${row.athleteId}:${row.stage}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (row.stage === "notice") await finishNotice(tenantId, row.athleteId);
    else await finishHandover(tenantId, row.athleteId);
  }
  return { noticed, handedOver };
}

/** Insert the stage row; true when this run made it (a rerun finds it and does nothing). */
async function recordStage(
  tenantId: string,
  athleteId: string,
  stage: "notice",
  today: IsoDate,
): Promise<boolean> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ athlete_id: string }[]>(
      `INSERT INTO athlete_handovers (tenant_id, athlete_id, stage, academy_day, created_at)
       VALUES (?::uuid, ?::uuid, ?, ?::date, now())
       ON CONFLICT (athlete_id, stage) DO NOTHING RETURNING athlete_id::text`,
      [fromPublicId("tenant", tenantId), fromPublicId("athlete", athleteId), stage, today],
    ),
  );
  return rows.length > 0;
}

/**
 * On the day: every guardian link of the athlete becomes `former` (shared nothing), their open
 * guardian invites for this athlete are withdrawn, and the `handed_over` row records who they were.
 * One transaction with the athlete row locked. True when this run handed over.
 */
async function handOver(tenantId: string, athleteId: string, today: IsoDate): Promise<boolean> {
  const orm = await getOrm();
  return retryOnDeadlock(() =>
    withTenant(orm, { tenantID: tenantId }, async (em) => {
      await lockAthletesInOrder(em, [athleteId]);
      const athlete = await em.findOne(
        AthleteRow,
        { id: athleteRef(athleteId) },
        { filters: { scope: false } },
      );
      if (!athlete || hasLeft(athlete.status)) return false;
      if (await em.findOne(AthleteHandoverRow, { athleteId: athlete.id, stage: "handed_over" }))
        return false;
      const links = await em.find(GuardianLinkRow, { athleteId: athlete.id });
      const now = new Date();
      for (const l of links) {
        if (l.status !== "former") {
          l.status = "former";
          l.shared = [];
          l.updatedAt = now;
        }
        await dropFromInvites(em, athlete.id, l.userId);
      }
      em.create(AthleteHandoverRow, {
        tenantId: tenantRef(tenantId),
        athleteId: athlete.id,
        stage: "handed_over",
        academyDay: today,
        formerGuardianIds: links.map((l) => fromPublicId("user", l.userId)),
        createdAt: now,
        // An adult with no guardian: nothing to tell or publish.
        completedAt: links.length ? null : now,
      });
      await em.flush();
      return true;
    }),
  );
}

/** The 30-day notices (once; then the row is complete). */
async function finishNotice(tenantId: string, athleteId: string): Promise<void> {
  const orm = await getOrm();
  const facts = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOne(AthleteHandoverRow, {
      athleteId: athleteRef(athleteId),
      stage: "notice",
    });
    if (!row || row.completedAt) return null;
    const athlete = await em.findOne(
      AthleteRow,
      { id: athleteRef(athleteId) },
      { filters: { scope: false } },
    );
    if (!athlete) return null;
    const links = await em.find(GuardianLinkRow, { athleteId: athlete.id, status: "active" });
    return { athlete, guardians: links.map((l) => l.userId) };
  });
  if (!facts) return;
  const self = selfLoginOf(facts.athlete);
  const locales = await localesOf(self ? [self, ...facts.guardians] : facts.guardians);
  const intents: NoticeIntent[] = facts.guardians.map((g) => ({
    recipientUserId: g,
    kind: "athlete_handover_soon",
    dedupeKey: `athlete-handover-soon:${athleteId}:${g}`,
    ...NOTICE[locales.get(g) ?? "en"].soonGuardian(facts.athlete.firstName, self !== null),
    athleteId,
    data: { athleteId },
  }));
  if (self)
    intents.push({
      recipientUserId: self,
      kind: "athlete_handover_soon",
      dedupeKey: `athlete-handover-soon:${athleteId}:${self}`,
      ...NOTICE[locales.get(self) ?? "en"].soonSelf(),
      athleteId,
      data: { athleteId },
    });
  await notifyAll(tenantId, intents);
  await recordSystemAudit(tenantId, "Athlete handover", {
    action: "athlete.handover_notice",
    scopePath: facts.athlete.scopePath,
    target: { type: "athlete", id: athleteId, label: null, athleteId },
    changes: [
      { field: "guardiansTold", after: facts.guardians.length, class: "internal" },
      { field: "athleteTold", after: self !== null, class: "internal" },
    ],
    dedupeKey: `athlete-handover-notice:${athleteId}`,
  });
  await markComplete(tenantId, athleteId, "notice");
}

/** After the flip committed: tell every read model, messaging, the athlete and the former guardians. */
async function finishHandover(tenantId: string, athleteId: string): Promise<void> {
  const orm = await getOrm();
  const facts = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOne(AthleteHandoverRow, {
      athleteId: athleteRef(athleteId),
      stage: "handed_over",
    });
    if (!row || row.completedAt) return null;
    const athlete = await em.findOne(
      AthleteRow,
      { id: athleteRef(athleteId) },
      { filters: { scope: false } },
    );
    if (!athlete) return null;
    return { athlete, former: row.formerGuardianIds.map((u) => toPublicId("user", u)) };
  });
  if (!facts) return;
  for (const g of facts.former) await afterGuardianLinked(tenantId, athleteId, g, "unlinked");
  await publishAthleteUpdated(tenantId, athleteId);
  const self = selfLoginOf(facts.athlete);
  await athleteHandedOver.publish({
    version: 1,
    dedupeKey: `athlete.handed-over:${athleteId}`,
    tenantId,
    athleteId,
    selfUserId: self,
    formerGuardianUserIds: facts.former,
    occurredAt: new Date().toISOString(),
  });
  await releaseAwaitingAtEighteen(tenantId, athleteId, facts.athlete.scopePath);
  const locales = await localesOf(self ? [self, ...facts.former] : facts.former);
  // Former guardians are told without the athlete id: they no longer reach the record.
  const intents: NoticeIntent[] = facts.former.map((g) => ({
    recipientUserId: g,
    kind: "athlete_handed_over",
    dedupeKey: `athlete-handed-over:${athleteId}:${g}`,
    ...NOTICE[locales.get(g) ?? "en"].doneGuardian(facts.athlete.firstName),
    athleteId: null,
    data: {},
  }));
  if (self)
    intents.push({
      recipientUserId: self,
      kind: "athlete_handed_over",
      dedupeKey: `athlete-handed-over:${athleteId}:${self}`,
      ...NOTICE[locales.get(self) ?? "en"].doneSelf(),
      athleteId,
      data: { athleteId },
    });
  await notifyAll(tenantId, intents);
  await recordSystemAudit(tenantId, "Athlete handover", {
    action: "athlete.handed_over",
    scopePath: facts.athlete.scopePath,
    target: { type: "athlete", id: athleteId, label: null, athleteId },
    changes: [
      { field: "formerGuardians", after: facts.former.length, class: "internal" },
      { field: "ownLogin", after: self !== null, class: "internal" },
    ],
    dedupeKey: `athlete-handed-over:${athleteId}`,
  });
  await liveAthlete(tenantId, facts.athlete);
  await markComplete(tenantId, athleteId, "handed_over");
}

async function markComplete(
  tenantId: string,
  athleteId: string,
  stage: "notice" | "handed_over",
): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.nativeUpdate(
      AthleteHandoverRow,
      { athleteId: athleteRef(athleteId), stage, completedAt: null },
      { completedAt: new Date() },
    ),
  );
}

/** Internal: the hourly run (the cron's endpoint). */
export const runAthleteHandover = api(
  { expose: false, method: "POST", path: "/internal/people/athlete-handover" },
  async (): Promise<HandoverRun> => guard(() => runHandover()),
);

export const _athleteHandover = new CronJob("people-athlete-handover", {
  title: "Tell athletes and guardians 30 days before 18, and hand the account over on the day",
  every: "1h",
  endpoint: runAthleteHandover,
});

// --- the athlete re-shares with a former guardian -------------------------------------------------------

export interface FormerGuardianWire {
  userId: string;
  name: string;
  /** What the athlete shares with them: [] | ["payments"] | ["everything"]. */
  shared: string[];
}

/** The caller's own athlete record, after its handover; anything else is refused. */
async function myHandedOverAthlete(em: EntityManager, a: ReturnType<typeof tenantCaller>) {
  const v = await loadViewer(em, a);
  if (!v.selfAthleteId) throw coded.notFound("people_athlete_not_found", "athlete not found");
  const athlete = await em.findOne(
    AthleteRow,
    { id: athleteRef(v.selfAthleteId) },
    { filters: { scope: false } },
  );
  if (!athlete) throw coded.notFound("people_athlete_not_found", "athlete not found");
  const done = await em.findOne(AthleteHandoverRow, {
    athleteId: athlete.id,
    stage: "handed_over",
  });
  if (!done)
    throw coded.failedPrecondition(
      "people_share_after_handover",
      "You can choose what your guardians see once you've taken over your account at 18",
    );
  return athlete;
}

/** A former guardian's link as the athlete sees it (re-shared with everything: active again). */
const isFormerLink = (l: { status: string; shared: string[] }) =>
  l.status === "former" || (l.status === "active" && l.shared.includes("everything"));

/**
 * `GET /people/me/former-guardians` — the athlete's former guardians and what each one sees. The
 * athlete themself only, after their handover.
 */
export const myFormerGuardians = api(
  { expose: true, auth: true, method: "GET", path: "/people/me/former-guardians" },
  async (): Promise<{ guardians: FormerGuardianWire[] }> =>
    guard(async () => {
      await requireOwnLogin();
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const athlete = await myHandedOverAthlete(em, a);
        const links = (await em.find(GuardianLinkRow, { athleteId: athlete.id })).filter(
          isFormerLink,
        );
        const people = links.length
          ? await em.find(GuardianRow, { userId: { $in: links.map((l) => l.userId) } })
          : [];
        const names = new Map<string, string>(
          people.map((g) => [g.userId, `${g.firstName} ${g.lastName}`.trim()]),
        );
        return {
          guardians: links.map((l) => ({
            userId: l.userId,
            name: names.get(l.userId) ?? "",
            shared: [...l.shared],
          })),
        };
      });
    }),
);

interface ShareRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  userId: string;
  /** [] (nothing), ["payments"], or ["everything"]. */
  areas: string[];
}

/**
 * `PUT /people/me/former-guardians/:userId/share` — the athlete chooses what a former guardian sees:
 * nothing, `payments` (may pay the athlete's fees and bookings; sees nothing else), or `everything`
 * (the guardian link is active again; the athlete can take it back here at any time). Consents stay
 * the athlete's own whatever they share. The athlete themself only, in their own session, after
 * their handover. Audited; the guardian is told. Idempotent.
 */
export const shareWithFormerGuardian = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/people/me/former-guardians/:userId/share",
  },
  async (req: ShareRequest): Promise<FormerGuardianWire> =>
    guard(async () => {
      await requireOwnLogin();
      const a = tenantCaller();
      refuseOnBehalf(a);
      fromPublicId("user", req.userId);
      const areas: GuardianShareArea[] = [];
      for (const x of Array.isArray(req.areas) ? req.areas : [])
        if (isGuardianShareArea(x)) areas.push(x);
        else
          throw coded.invalidArgument(
            "people_share_area_invalid",
            "Share nothing, payments, or everything",
          );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `shareWithFormerGuardian:${req.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const next = sharedLinkOf(areas);
          const orm = await getOrm();
          const r = await retryOnDeadlock(() =>
            withTenant(orm, a, async (em) => {
              const athlete = await myHandedOverAthlete(em, a);
              await lockAthletesInOrder(em, [athlete.id]);
              const link = await em.findOne(GuardianLinkRow, {
                athleteId: athlete.id,
                userId: userRef(req.userId),
              });
              if (!link || !isFormerLink(link))
                throw coded.notFound(
                  "people_guardian_not_linked_to_this_athlete",
                  "guardian not linked to this athlete",
                );
              const before = { status: link.status, shared: [...link.shared] };
              link.status = next.status;
              link.shared = [...next.shared];
              link.updatedAt = new Date();
              await em.flush();
              const g = await em.findOne(GuardianRow, { userId: link.userId });
              return {
                athlete,
                before,
                name: g ? `${g.firstName} ${g.lastName}`.trim() : "",
              };
            }),
          );
          if (r.before.status !== next.status) {
            await afterGuardianLinked(
              a.tenantID,
              r.athlete.id,
              req.userId,
              next.status === "active" ? "linked" : "unlinked",
            );
            await publishAthleteUpdated(a.tenantID, r.athlete.id);
          }
          if (r.before.shared.join(",") !== next.shared.join(",")) {
            await recordAudit(a, a.tenantID, {
              action: "guardian_link.shared",
              scopePath: r.athlete.scopePath,
              target: {
                type: "guardian_link",
                id: `${r.athlete.id}:${req.userId}`,
                label: null,
                athleteId: r.athlete.id,
                parent: { type: "guardian", id: req.userId },
              },
              changes: [
                {
                  field: "shared",
                  before: r.before.shared.join(",") || null,
                  after: next.shared.join(",") || null,
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            const locale = (await localesOf([req.userId])).get(req.userId) ?? "en";
            await notifyAll(a.tenantID, [
              {
                recipientUserId: req.userId,
                kind: "athlete_shared",
                dedupeKey: `athlete-shared:${r.athlete.id}:${req.userId}:${next.shared.join(",") || "none"}:${req.idempotencyKey}`,
                ...NOTICE[locale].shared(r.athlete.firstName, next.shared[0] ?? null),
                athleteId: next.status === "active" ? r.athlete.id : null,
                data: next.status === "active" ? { athleteId: r.athlete.id } : {},
              },
            ]);
          }
          await liveAthlete(a.tenantID, r.athlete);
          return { userId: req.userId, name: r.name, shared: [...next.shared] };
        },
      );
    }),
);

// --- staff: adults handed over with no own login yet -------------------------------------------------------

export interface WithoutLoginWire {
  athleteId: string;
  firstName: string;
  lastName: string;
  /** The academy day of the handover. */
  handedOverOn: string;
}

/**
 * `GET /people/handover/without-login` — athletes who took over at 18 but have no own login yet,
 * for staff to invite (`inviteAthleteOwnLogin`): the record holds no address of the athlete's, so
 * the invite needs one. Staff with `athletes.edit` at each athlete's scope; oldest handover first.
 */
export const handedOverWithoutLogin = api(
  { expose: true, auth: true, method: "GET", path: "/people/handover/without-login" },
  async (): Promise<{ athletes: WithoutLoginWire[] }> =>
    guard(async () => {
      await requireOwnLogin();
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          AthleteHandoverRow,
          { stage: "handed_over" },
          { orderBy: { academyDay: "asc" }, limit: 500 },
        );
        if (!rows.length) return { athletes: [] };
        const athletes = await em.find(
          AthleteRow,
          { id: { $in: rows.map((r) => r.athleteId) }, userId: null },
          { filters: { scope: false } },
        );
        const day = new Map<string, string>(rows.map((r) => [r.athleteId, String(r.academyDay)]));
        return {
          athletes: athletes
            .filter((x) => !hasLeft(x.status) && can(a, "athletes.edit", x.scopePath))
            .map((x) => ({
              athleteId: x.id,
              firstName: x.firstName,
              lastName: x.lastName,
              handedOverOn: day.get(x.id) ?? "",
            }))
            .sort((p, q) => p.handedOverOn.localeCompare(q.handedOverOn)),
        };
      });
    }),
);
