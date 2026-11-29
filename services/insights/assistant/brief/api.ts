import { fromPublicId, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { api, type Header } from "encore.dev/api";
import { config } from "~encore/clients";

import type { AuthData } from "../../../lib/auth-data";
import { tenantCaller } from "../../../lib/authz";
import { coded, guard } from "../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../lib/idempotency";
import { profileOf } from "../agent/profile";
import { recordAudit } from "../audit-publish";
import { idempotencyStore } from "../cache";
import { AssistantBriefRunRow, AssistantBriefScheduleRow } from "../entities";
import { callerIsMinorAthlete } from "../minors";
import { getOrm } from "../orm";
import { aiPermits } from "../permissions";
import {
  BRIEF_CHANNEL_FLAG,
  BRIEF_EXTRA_CHANNELS,
  BRIEF_FLAG,
  briefSections,
  briefStopHash,
  briefWords,
  channelAvailability,
  formatBriefTime,
  isBriefStopToken,
  parseBriefSchedule,
  type BriefExtraChannel,
  type ChannelUnavailable,
} from "./rules";

/*
 * A member's own morning brief (ACA-2736): nothing runs for anyone who has not switched it on.
 *
 *   GET  /assistant/brief        whether it is available to me here, my schedule, and which extra
 *                                channels can carry it (server-decided)
 *   PUT  /assistant/brief        switch it on (time, time zone, channels, language) or off; off is
 *                                always allowed (it is the member's own data)
 *   POST /assistant/brief/stop   the opt-out link every brief ends with (`/ai/brief/stop?t=…`):
 *                                signed-in, the brief must be this member's in this academy
 *
 * The member themself only: the academy and the user come from the session, never the body. With
 * `ai.morningBrief` off the brief is `available: false`, switching it on is refused and the runner
 * reads nothing in that academy. Changes are audited with the field names and counts only.
 */

type Caller = AuthData & { tenantID: string; userID: string };

export const BRIEF_UNAVAILABLE = "The Academorix AI morning brief isn't available here";
export const BRIEF_CHANNEL_UNAVAILABLE =
  "That channel can't carry your morning brief here. Choose another one.";

/** The academy's flag for `key`, read as the member (fails closed). */
async function flagOn(a: Caller, key: string): Promise<boolean> {
  try {
    return (await config.capabilityFlag({ key }, { authData: a })).on;
  } catch {
    return false;
  }
}

/**
 * The channels the member has linked to the assistant here. The link store (ACA-2718, channel
 * linking) is not part of this branch, so no member can hold a WhatsApp or Telegram link yet and
 * both answer `not_linked`; email needs no link.
 */
const NO_LINKS: ReadonlySet<BriefExtraChannel> = new Set();

/** The signed-in member in their session's academy. */
function member(): Caller {
  const a = tenantCaller();
  const userID = a.userID;
  if (typeof userID !== "string" || !userID)
    throw coded.unauthenticated("sign_in_required", "sign in required");
  return { ...a, userID };
}

/** Whether the brief can be switched on by this member here (flag, role, age, AI permissions). */
export async function briefAvailableFor(a: Caller): Promise<boolean> {
  if (!(await flagOn(a, BRIEF_FLAG))) return false;
  if (!briefSections(profileOf(a)).length) return false;
  if (await callerIsMinorAthlete(a).catch(() => true)) return false;
  return aiPermits(a, "briefs.scheduled");
}

async function channelOptionsFor(a: Caller) {
  const flags: Record<BriefExtraChannel, boolean> = {
    email: false,
    whatsapp: false,
    telegram: false,
  };
  for (const c of BRIEF_EXTRA_CHANNELS) flags[c] = await flagOn(a, BRIEF_CHANNEL_FLAG[c]);
  return channelAvailability(flags, NO_LINKS);
}

export interface BriefChannelOptionWire {
  /** email | whatsapp | telegram */
  channel: string;
  available: boolean;
  /** Why not: flag_off (the academy hasn't turned it on) | not_linked (link it first). */
  reason: string | null;
}

export interface MorningBriefWire {
  /** The academy's flag is on and the member may have one (server-decided). */
  available: boolean;
  optedIn: boolean;
  /** "07:30", in `timeZone` (null when off). */
  time: string | null;
  timeZone: string | null;
  /** The channels added to the app's own copy (email | whatsapp | telegram). */
  channels: string[];
  /** en | ar | ru (null when off). */
  locale: string | null;
  channelOptions: BriefChannelOptionWire[];
}

function optionsWire(
  o: Record<BriefExtraChannel, ChannelUnavailable | null>,
): BriefChannelOptionWire[] {
  return BRIEF_EXTRA_CHANNELS.map((c) => ({ channel: c, available: !o[c], reason: o[c] }));
}

async function viewFor(a: Caller): Promise<MorningBriefWire> {
  const row = await withTenant(await getOrm(), a, (em) =>
    em.findOne(AssistantBriefScheduleRow, { userId: a.userID }),
  );
  return {
    available: await briefAvailableFor(a),
    optedIn: !!row,
    time: row ? formatBriefTime(row.localMinutes) : null,
    timeZone: row?.timeZone ?? null,
    channels: row ? [...row.channels] : [],
    locale: row?.locale ?? null,
    channelOptions: optionsWire(await channelOptionsFor(a)),
  };
}

export const morningBrief = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/brief" },
  async (): Promise<MorningBriefWire> => guard(async () => viewFor(member())),
);

interface SetMorningBriefRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  optedIn: boolean;
  /** "07:30": a quarter hour between 05:00 and 21:45 (required to switch it on). */
  time?: string | null;
  /** IANA time zone, e.g. "Asia/Dubai" (required to switch it on). */
  timeZone?: string | null;
  /** Extra channels (email | whatsapp | telegram); the app's own copy is always on. */
  channels?: string[] | null;
  /** en | ar | ru (default en). */
  locale?: string | null;
}

/** Turn a member's brief off in their academy; true when there was one. */
export async function stopBriefFor(a: Caller, source: "settings" | "link"): Promise<boolean> {
  const removed = await withTenant(await getOrm(), a, (em) =>
    em.nativeDelete(AssistantBriefScheduleRow, { userId: a.userID }),
  );
  if (removed)
    await recordAudit(a, a.tenantID, {
      action: "assistant.brief_opted_out",
      scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
      target: { type: "ai_workflow", id: "morning_brief", label: "morning_brief" },
      changes: [
        { field: "optedIn", after: false, class: "internal" },
        { field: "source", after: source, class: "internal" },
      ],
    });
  return removed > 0;
}

export const setMorningBrief = api(
  { expose: true, auth: true, method: "PUT", path: "/assistant/brief" },
  async (req: SetMorningBriefRequest): Promise<MorningBriefWire> =>
    guard(async () => {
      const a = member();
      if (typeof req.optedIn !== "boolean")
        throw coded.invalidArgument("assistant_optedin_is_required", "optedIn is required");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setMorningBrief",
          key: req.idempotencyKey,
        },
        async () => {
          if (!req.optedIn) {
            await stopBriefFor(a, "settings");
            return viewFor(a);
          }
          if (!(await briefAvailableFor(a)))
            throw coded.failedPrecondition("assistant_brief_unavailable", BRIEF_UNAVAILABLE);
          const parsed = parseBriefSchedule({
            time: req.time,
            timeZone: req.timeZone,
            channels: req.channels,
            locale: req.locale,
          });
          if (!parsed.ok)
            throw coded.invalidArgument(parsed.code, "the morning brief's settings are not valid");
          const s = parsed.schedule;
          const options = await channelOptionsFor(a);
          if (s.channels.some((c) => options[c] !== null))
            throw coded.failedPrecondition(
              "assistant_brief_channel_unavailable",
              BRIEF_CHANNEL_UNAVAILABLE,
            );
          const created = await withTenant(await getOrm(), a, async (em) => {
            await em.execute(
              "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
              [fromPublicId("tenant", a.tenantID)],
            );
            const row = await em.findOne(AssistantBriefScheduleRow, { userId: a.userID });
            const now = new Date();
            const fields = {
              localMinutes: s.minutes,
              timeZone: s.timeZone,
              channels: [...s.channels],
              locale: s.locale,
              updatedAt: now,
            };
            if (row) em.assign(row, fields);
            else
              em.create(AssistantBriefScheduleRow, {
                id: randomUUID(),
                tenantId: a.tenantID,
                userId: a.userID,
                createdAt: now,
                ...fields,
              });
            await em.flush();
            return !row;
          });
          await recordAudit(a, a.tenantID, {
            action: created ? "assistant.brief_opted_in" : "assistant.brief_changed",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
            target: { type: "ai_workflow", id: "morning_brief", label: "morning_brief" },
            changes: [
              { field: "time", after: formatBriefTime(s.minutes), class: "internal" },
              { field: "channels", after: s.channels.join(",") || "in_app", class: "internal" },
              { field: "locale", after: s.locale, class: "internal" },
            ],
          });
          return viewFor(a);
        },
      );
    }),
);

interface StopMorningBriefRequest {
  /** The opt-out token from the brief's link (`t`). */
  t: string;
  /** The reader's language for the fixed words. */
  locale?: string;
}

export interface StopMorningBriefResponse {
  /** stopped: turned off now; already: it was off; closed: this link isn't this member's here. */
  outcome: "stopped" | "already" | "closed";
  message: string;
}

/**
 * `POST /assistant/brief/stop` — the opt-out link of any brief. Opening the page changes nothing
 * (a mail scanner is harmless); this press does. The token must be one this member was sent in
 * this academy (its SHA-256 on one of their run rows); anything else answers the same fixed words.
 */
export const stopMorningBrief = api(
  { expose: true, auth: true, method: "POST", path: "/assistant/brief/stop" },
  async (req: StopMorningBriefRequest): Promise<StopMorningBriefResponse> =>
    guard(async () => {
      const a = member();
      const w = briefWords(req.locale);
      if (!isBriefStopToken(req.t)) return { outcome: "closed", message: w.closed };
      const run = await withTenant(await getOrm(), a, (em) =>
        em.findOne(AssistantBriefRunRow, { stopHash: briefStopHash(req.t), userId: a.userID }),
      );
      if (!run) return { outcome: "closed", message: w.closed };
      const stopped = await stopBriefFor(a, "link");
      return stopped
        ? { outcome: "stopped", message: w.stopped }
        : { outcome: "already", message: w.already };
    }),
);
