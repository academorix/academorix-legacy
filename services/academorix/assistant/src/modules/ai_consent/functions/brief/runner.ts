import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { randomUUID } from "node:crypto";
import { api, APIError } from "encore.dev/api";
import { error as logError, warn } from "encore.dev/log";
import { ai, config, identity, notifications } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../../../platform/service-kit/env-config";
import { coded } from "../../../../../../../platform/service-kit/errors";
import { authAs } from "../../../../../../../platform/service-kit/synthetic-auth";
import { profileOf } from "../../../chat/functions/profile.function";
import { systemPrompt } from "../../../capabilities/functions/capabilities.function";
import { checkDraft } from "../../../capabilities/functions/checks.function";
import { linkedWhatsAppNumber } from "../channels/link";
import { recordChannelSend } from "../channels/metering";
import { sendBriefOnWhatsApp } from "../channels/whatsapp";
import { briefConsentOn, channelDelivery } from "../consent-channels";
import { saveDraft } from "../../../drafts/actions/drafts.action";
import {
  AssistantBriefRunRow,
  AssistantBriefScheduleRow,
} from "../../../../database/entities/entities";
import { callerIsMinorAthlete } from "../minors.function";
import { getOrm } from "../../../../database/orm";
import { aiPermits } from "../../../sidekick/actions/permissions.action";
import { policyBriefOpen, policyChannelOnFor } from "../policy/store";
import { retentionWindowDays } from "../../../data_lifecycle/services/retention-window.service";
import { readBriefFacts } from "./facts";
import {
  BRIEF_CAPABILITY,
  BRIEF_FLAG,
  BRIEF_MAX_OUTPUT_TOKENS,
  BRIEF_PURPOSE,
  BRIEF_SENDABLE_CHANNELS,
  briefDeliveryChannels,
  briefDue,
  briefGate,
  briefHasContent,
  briefIntents,
  briefPrompt,
  briefSections,
  briefStopHash,
  briefStopUrl,
  briefTemplateDate,
  briefTextProblems,
  localClock,
  newBriefStopToken,
  type BriefChannel,
  type BriefLocale,
  type BriefSkipReason,
} from "./rules";

/*
 * The morning brief's runner (ACA-2736), on the scheduled workflow pattern (workflows/runner.ts):
 * every 15 minutes, every academy with a brief switched on → only if that academy's
 * `ai.morningBrief` is on (off everywhere by default: no read, no model call) → each member whose
 * chosen time has come in their own time zone:
 *
 *   1. claim the day's run row (unique per academy × member × local date): a second look the same
 *      day finds it taken and sends nothing;
 *   2. the member's current yes for the brief (`morning_brief` consent, ACA-2755): none, or a no
 *      from the settings card, the opt-out link or the channel switches → skipped before identity
 *      is asked for anything;
 *   3. the member's real AuthData from identity (`memberAuthData`, purpose `ai.brief.morning`):
 *      read-only, never written with; a member who left the academy has their schedule removed;
 *   4. still eligible: their role covers something, never an athlete under 18, their AI
 *      permissions allow scheduled briefs, AI on for the academy;
 *   5. the role's facts as the member (facts.ts: counts and consented first names); nothing to say
 *      → no model call, nothing sent;
 *   6. one engine call as the member (kill switch, academy switch, cap, redaction, metered in
 *      credits as `workflow.morning-brief`), the draft checks and the brief's own (no contact
 *      detail, not over-long): regenerated once, then held (nothing sent);
 *   7. the text kept as the member's AI draft and delivered: the inbox row always; an email only
 *      when chosen and the channel gate lets it through (`channelDelivery` with `brief: true`:
 *      the academy's AI switch, `ai.channels.email` and `ai.morningBrief`, the member's live
 *      email link and their yes for email and for the brief, the children rule, residency, the
 *      link's call count) with no child withheld. Both end with the brief's own opt-out link; the
 *      push says only that it is ready.
 *
 * The open review of member AuthData for scheduled jobs (AI addendum risk 7) applies to this
 * runner: the brief stays off in production until that review and the switch-on gates are done.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const SYSTEM = "Academorix AI morning brief";
const DAY = 86_400_000;

async function academyFlag(tenantId: string, key: string): Promise<boolean> {
  try {
    const r = await config.capabilityFlag(
      { key },
      { authData: authAs({ tenantID: tenantId, name: SYSTEM }) },
    );
    return r.on;
  } catch {
    return false; // fail closed
  }
}

/** Claim the day's run; null when it was already claimed (a re-run sends nothing). */
async function claim(tenantId: string, userId: string, date: string): Promise<string | null> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const id = randomUUID();
    const now = new Date();
    const res = await em.execute<{ id: string }[]>(
      `INSERT INTO assistant_brief_runs
         (id, tenant_id, user_id, local_date, status, channels, created_at, updated_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?, 'pending', '{}', ?, ?)
       ON CONFLICT (tenant_id, user_id, local_date) DO NOTHING
       RETURNING id::text AS id`,
      [id, fromPublicId("tenant", tenantId), fromPublicId("user", userId), date, now, now],
    );
    return res.length ? id : null;
  });
}

async function settle(
  tenantId: string,
  runId: string,
  o: {
    status: "pending" | "sent" | "skipped" | "failed";
    reason?: BriefSkipReason | "error" | null;
    channels?: BriefChannel[];
    draftId?: string | null;
    callId?: string | null;
    stopHash?: string | null;
  },
) {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const r = await em.findOne(AssistantBriefRunRow, { id: runId });
    if (!r) return;
    // Only what this step knows: a later failure keeps the draft, the call and the opt-out hash
    // already stored, so a link that went out before it still works.
    em.assign(r, {
      status: o.status,
      reason: o.reason ?? null,
      ...(o.channels ? { channels: o.channels } : {}),
      ...(o.draftId !== undefined ? { draftId: o.draftId } : {}),
      ...(o.callId !== undefined ? { callId: o.callId } : {}),
      ...(o.stopHash !== undefined ? { stopHash: o.stopHash } : {}),
      updatedAt: new Date(),
    });
    await em.flush();
  });
}

/** The engine's refusals that mean "AI is off / out of credit here": skipped, not failed. */
const aiUnavailable = (e: unknown) =>
  e instanceof APIError && (e.code === "failed_precondition" || e.code === "resource_exhausted");

export interface BriefRunOutcome {
  status: "sent" | "skipped" | "failed" | "already";
  reason?: string | null;
  channels?: BriefChannel[];
}

export interface BriefScheduleLike {
  userId: string;
  localMinutes: number;
  timeZone: string;
  channels: readonly string[];
  locale: string;
}

const asLocale = (v: string): BriefLocale => (v === "ar" || v === "ru" ? v : "en");

/** One member's brief for one local date. Never throws (a failure is recorded on the run). */
export async function runBriefFor(
  tenantId: string,
  schedule: BriefScheduleLike,
  date: string,
): Promise<BriefRunOutcome> {
  const runId = await claim(tenantId, schedule.userId, date);
  if (!runId) return { status: "already" };
  const skip = async (reason: BriefSkipReason): Promise<BriefRunOutcome> => {
    await settle(tenantId, runId, { status: "skipped", reason });
    return { status: "skipped", reason };
  };
  try {
    // No current yes for the brief: nothing more is asked or read (ACA-2755).
    if (!(await briefConsentOn(tenantId, schedule.userId))) return await skip("consent_missing");
    const { authData } = await identity.memberAuthData({
      tenantId,
      userId: schedule.userId,
      purpose: BRIEF_PURPOSE,
    });
    if (!authData?.tenantID || authData.userID !== schedule.userId) {
      // They left the academy: their schedule goes too (nothing runs for them again here).
      await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.nativeDelete(AssistantBriefScheduleRow, { userId: schedule.userId }),
      );
      return await skip("not_member");
    }
    const a: Caller = { ...authData, tenantID: authData.tenantID, userID: schedule.userId };
    const sections = briefSections(profileOf(a));
    const gate = briefGate({
      sections: sections.length,
      // An unreadable age counts as under 18.
      minor: sections.length > 0 && (await callerIsMinorAthlete(a).catch(() => true)),
      permitted: sections.length > 0 && (await aiPermits(a, "briefs.scheduled")),
      aiOn: sections.length > 0 && (await ai.availability({ authData: a })).on,
    });
    if (gate) return await skip(gate);
    // ACA-2744: the academy's AI policy, read for every run: the brief on for one of their roles.
    if (!(await policyBriefOpen(a))) return await skip("policy_off");

    const { facts, namedAthleteIds } = await readBriefFacts(a, sections, date, schedule.timeZone);
    if (!briefHasContent(facts)) return await skip("nothing_to_say");

    const locale = asLocale(schedule.locale);
    const prompt = briefPrompt(facts);
    const generate = () =>
      ai.generate(
        {
          capability: BRIEF_CAPABILITY,
          system: systemPrompt(locale),
          prompt,
          maxOutputTokens: BRIEF_MAX_OUTPUT_TOKENS,
          contextRecords: 1,
          // ACA-2751: metered as the morning brief's, in credits as in the app (same caps).
          channel: "brief",
        },
        { authData: a },
      );
    const pass = (text: string, attempt: number) => {
      const checks = checkDraft(text, prompt, locale, attempt);
      return { checks, ok: checks.pass && !briefTextProblems(text).length };
    };
    let res = await generate();
    let verdict = pass(res.text, 1);
    if (!verdict.ok) {
      res = await generate();
      verdict = pass(res.text, 2);
    }
    const draftId = await saveDraft(a, {
      capability: BRIEF_CAPABILITY,
      subjectKind: null,
      subjectId: null,
      locale,
      status: verdict.ok ? "generated" : "held",
      content: verdict.ok ? res.text : "",
      checks: { ...verdict.checks, pass: verdict.ok },
      model: res.model,
      callId: res.id,
    });
    if (!verdict.ok) {
      await settle(tenantId, runId, { status: "skipped", reason: "held", draftId, callId: res.id });
      return { status: "skipped", reason: "held" };
    }

    const token = newBriefStopToken();
    const stopUrl = briefStopUrl(envConfig().consoleUrl, token);
    if (!stopUrl) throw new Error("no console origin for the brief's opt-out link");
    // Email only through the channel gate, as the member, for the children the text names, and
    // only while the academy's AI policy (ACA-2744, read for every run) has email on.
    let emailGate: { allowed: boolean; withheld: number } | null = null;
    if (schedule.channels.includes("email") && (await policyChannelOnFor(a, "email"))) {
      try {
        const g = await channelDelivery(a, "email", {
          brief: true,
          athleteIds: namedAthleteIds,
        });
        emailGate = { allowed: g.allowed, withheld: g.allowed ? g.athletes.withheld : 0 };
        if (!g.allowed) warn("ai morning brief email not sent", { reason: g.reason });
        else if (g.athletes.withheld)
          warn("ai morning brief email not sent", { reason: "children" });
      } catch {
        emailGate = { allowed: false, withheld: 0 };
        warn("ai morning brief email not sent", { reason: "unreadable" });
      }
    }
    // ACA-2735: WhatsApp only once it is in BRIEF_SENDABLE_CHANNELS (after its verify), only while
    // the academy's AI policy has it on, through the gate as the member, never naming a withheld
    // child, and only to the verified phone of their live WhatsApp link (a minor was skipped above).
    let whatsappTo: string | null = null;
    if (
      BRIEF_SENDABLE_CHANNELS.includes("whatsapp") &&
      schedule.channels.includes("whatsapp") &&
      (await policyChannelOnFor(a, "whatsapp"))
    ) {
      try {
        const g = await channelDelivery(a, "whatsapp", {
          brief: true,
          athleteIds: namedAthleteIds,
        });
        if (!g.allowed) warn("ai morning brief whatsapp not sent", { reason: g.reason });
        else if (g.athletes.withheld)
          warn("ai morning brief whatsapp not sent", { reason: "children" });
        else {
          whatsappTo = await linkedWhatsAppNumber(a);
          if (!whatsappTo) warn("ai morning brief whatsapp not sent", { reason: "not_linked" });
        }
      } catch {
        warn("ai morning brief whatsapp not sent", { reason: "unreadable" });
      }
    }
    const channels = briefDeliveryChannels(emailGate);
    const email = channels.includes("email");
    // The token's hash is stored before anything is sent, so every link that goes out works.
    await settle(tenantId, runId, {
      status: "pending",
      draftId,
      callId: res.id,
      stopHash: briefStopHash(token),
    });
    await notifications.emitIntents(
      {
        intents: briefIntents({
          recipientUserId: a.userID,
          locale,
          date,
          draftId,
          text: res.text,
          stopUrl,
          email,
        }),
      },
      { authData: authAs({ tenantID: tenantId, name: SYSTEM }) },
    );
    // ACA-2751: the email's cost to the platform, once per run (best effort, never stops the brief).
    if (email) await recordChannelSend(a, "email", { mode: "session", refId: `brief:${runId}` });
    if (whatsappTo) {
      const wa = await sendBriefOnWhatsApp(whatsappTo, {
        text: res.text,
        templateDate: briefTemplateDate(date, locale),
        locale,
      }).catch(() => null);
      if (wa && wa.sent > 0 && wa.mode !== "none") {
        channels.push("whatsapp");
        // ACA-2751: in the window or as the approved template, once per run.
        await recordChannelSend(a, "whatsapp", {
          mode: wa.mode,
          refId: wa.providerRef ?? `brief:${runId}:whatsapp`,
          messages: wa.sent,
        });
      } else warn("ai morning brief whatsapp not sent", { reason: "send" });
    }
    await settle(tenantId, runId, {
      status: "sent",
      channels,
      draftId,
      callId: res.id,
      stopHash: briefStopHash(token),
    });
    return { status: "sent", channels };
  } catch (e) {
    if (aiUnavailable(e)) return skip("ai_off");
    warn("ai morning brief run failed", {
      error: e instanceof APIError ? e.code : e instanceof Error ? e.name : "error",
    });
    await settle(tenantId, runId, { status: "failed", reason: "error" }).catch(() => undefined);
    return { status: "failed", reason: "error" };
  }
}

export interface BriefSweepResult {
  academies: number;
  sent: number;
  skipped: number;
  failed: number;
}

/** Every academy with a brief switched on, at `now` (the flag checked per academy). */
export async function runBriefsAt(now: Date): Promise<BriefSweepResult> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every tenant for the cron
  const tenants = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  const out: BriefSweepResult = { academies: 0, sent: 0, skipped: 0, failed: 0 };
  for (const t of tenants) {
    const tenantId = toPublicId("tenant", t.tenant_id);
    try {
      const schedules = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.find(AssistantBriefScheduleRow, {}, { orderBy: { createdAt: "asc" } }),
      );
      // Off (the default): nothing is read and no model is called for this academy.
      if (!schedules.length || !(await academyFlag(tenantId, BRIEF_FLAG))) continue;
      out.academies++;
      for (const s of schedules) {
        let clock: { date: string; minutes: number };
        try {
          clock = localClock(now, s.timeZone);
        } catch {
          continue; // a zone this runtime no longer knows: nothing is sent, the others go on
        }
        if (!briefDue(s.localMinutes, clock)) continue;
        const r = await runBriefFor(tenantId, s, clock.date);
        if (r.status === "sent") out.sent++;
        else if (r.status === "skipped") out.skipped++;
        else if (r.status === "failed") out.failed++;
      }
    } catch (e) {
      logError("ai morning brief failed for an academy", {
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  return out;
}

/** Internal: run the briefs due at `at` (operators and tests; the cron runs it every 15 minutes). */
export const runMorningBriefs = api(
  { expose: false, method: "POST", path: "/internal/assistant/brief/run" },
  async (req: { at?: string }): Promise<BriefSweepResult> => {
    const now = req.at ? new Date(req.at) : new Date();
    if (Number.isNaN(now.getTime()))
      throw coded.invalidArgument("assistant_at_must_be_date", "at must be a date");
    return runBriefsAt(now);
  },
);

/** Cron target (no parameters). */
export const runMorningBriefsQuarterly = api(
  { expose: false, method: "POST", path: "/internal/assistant/brief/run-due" },
  async (): Promise<BriefSweepResult> => runBriefsAt(new Date()),
);

// --- retention ------------------------------------------------------------------------------------

/** Run rows (ids, a date, a reason word, the opt-out hash) are kept 90 days, like the drafts. */
export const BRIEF_RUN_RETENTION_DAYS = RETENTION_WINDOWS["retention.ai.workingCopyDays"].default;

export const purgeOldBriefRuns = api(
  { expose: false, method: "POST", path: "/internal/assistant/brief/purge" },
  async (req: { at?: string }): Promise<{ runs: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(
      now.getTime() - (await retentionWindowDays("retention.ai.workingCopyDays")) * DAY,
    );
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every tenant for the cron
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    let runs = 0;
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        runs += await withTenant(orm, { tenantID }, (em) =>
          em.nativeDelete(AssistantBriefRunRow, { createdAt: { $lt: cutoff } }),
        );
      } catch (e) {
        logError("assistant brief run purge failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return { runs };
  },
);

export const purgeOldBriefRunsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/brief/purge-daily" },
  async (): Promise<{ runs: number }> => purgeOldBriefRuns({}),
);
