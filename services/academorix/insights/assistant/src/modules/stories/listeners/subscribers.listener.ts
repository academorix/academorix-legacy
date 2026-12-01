import {
  MILESTONE_LABEL,
  storyDedupeKey,
  triggerOfAward,
  triggerOfMatchEvent,
  type MatchMilestone,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { competitions as competition } from "~encore/clients";

import {
  matchEvents,
  type MatchEventsV1,
} from "../../../../../../coaching/competitions/src/infra/topics";
import { awardIssued, type AwardIssuedV1 } from "../../../../../../coaching/player-development/src/infra/topics";
import { StoryDraftRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { createStory, flagOnFor, STORIES_FLAG, storiesSystem } from "../services/generator.service";

/*
 * Auto stories (plan ai-full-scope §17) from the match log and milestone awards. Both topics carry
 * ids only; the facts are read from competition (as a system job, the tenant from the event). Nothing
 * is read or drafted while `stories.auto` is off for the academy. A voided log entry discards the
 * open draft it started.
 */

type Facts = Awaited<ReturnType<typeof competition.matchFacts>>;

/** Log entries that can start (or, voided, discard) a story; everything else is ignored unread. */
const STORY_KINDS: ReadonlySet<string> = new Set([
  "kickoff",
  "goal",
  "period_end",
  "full_time_confirmed",
  "voided",
]);

/** The score when the entry happened (a late or redelivered message still shows that moment's). */
function scoreAt(f: Facts, ev: Facts["events"][number] | null | undefined) {
  if (!ev) return { ours: f.state.ours, theirs: f.state.theirs };
  const upTo = (e: Facts["events"][number]) =>
    e.period < ev.period || (e.period === ev.period && e.minute <= ev.minute);
  let ours = 0;
  let theirs = 0;
  for (const e of f.events)
    if (e.kind === "goal" && !e.voidedAt && upTo(e)) {
      if (e.side === "ours") ours++;
      else if (e.side === "theirs") theirs++;
    }
  return { ours, theirs };
}

const team = (f: Facts) => ({
  id: f.teamId,
  name: f.teamName,
  scopePath: f.scopePath,
  sportKey: f.sportKey,
});

/** Handler of `assistant-stories-match-events` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onStoryMatchEvent(m: MatchEventsV1): Promise<string | null> {
  if (m.version !== 1) return null;
  if (!STORY_KINDS.has(m.kind)) return null;
  if (m.kind === "goal" && m.side !== "ours") return null;
  const sys = storiesSystem(m.tenantId);
  if (!(await flagOnFor(sys, STORIES_FLAG))) return null;
  if (m.kind === "voided") {
    await discardFromEvent(m.tenantId, m.eventId);
    return null;
  }
  const f = await competition.matchFacts({
    tenantId: m.tenantId,
    fixtureId: m.fixtureId,
    squadNames: true,
  });
  const ev = m.eventId ? f.events.find((e) => e.id === m.eventId) : null;
  if (m.eventId && (!ev || ev.voidedAt)) return null;
  const trigger = triggerOfMatchEvent({ kind: m.kind, side: m.side, period: ev?.period ?? null });
  if (!trigger) return null;
  const tagged =
    trigger === "goal" && ev?.athleteId
      ? [ev.athleteId]
      : trigger === "lineup_confirmed"
        ? [...(ev?.onPitch ?? [])]
        : [];
  const row = await createStory({
    tenantId: m.tenantId,
    trigger,
    team: team(f),
    fixtureId: m.fixtureId,
    source: { fixtureId: m.fixtureId, eventId: m.eventId },
    dedupeKey: storyDedupeKey(trigger, { fixtureId: m.fixtureId, eventId: m.eventId }),
    score: scoreAt(f, ev),
    minute: ev?.minute ?? null,
    tagged,
    firstNames: new Map(f.names.map((n) => [n.athleteId, n.firstName])),
    media: [],
    result: null,
    label: null,
    opponent: f.opponent,
    audience: "team",
    saveToHighlights: trigger === "full_time",
    by: null,
  });
  return (row?.id as string | undefined) ?? null;
}

async function discardFromEvent(tenantId: string, eventId: string | null) {
  if (!eventId) return;
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.find(StoryDraftRow, {
      status: { $in: ["draft", "needs_approval"] },
      fixtureId: { $ne: null },
    });
    const at = new Date();
    for (const r of rows)
      if (r.sourceRefs.eventId === eventId) {
        r.status = "discarded";
        r.decidedAt = at;
        r.updatedAt = at;
      }
    await em.flush();
  });
}

/** Handler of `assistant-stories-awards`: a celebrated match milestone. */
export async function onStoryAward(m: AwardIssuedV1): Promise<string | null> {
  if (m.version !== 1) return null;
  const trigger = triggerOfAward(m);
  if (!trigger || !m.fixtureId) return null;
  const sys = storiesSystem(m.tenantId);
  if (!(await flagOnFor(sys, STORIES_FLAG))) return null;
  const f = await competition.matchFacts({
    tenantId: m.tenantId,
    fixtureId: m.fixtureId,
    squadNames: true,
  });
  const label =
    (m.milestone && MILESTONE_LABEL[m.milestone as MatchMilestone]) || m.templateName || null;
  const row = await createStory({
    tenantId: m.tenantId,
    trigger,
    team: team(f),
    fixtureId: m.fixtureId,
    source: {
      fixtureId: m.fixtureId,
      awardId: m.awardId,
      milestone: m.milestone ?? null,
      athleteId: m.athleteId,
    },
    dedupeKey: storyDedupeKey(trigger, { awardId: m.awardId }),
    score: null,
    minute: null,
    tagged: [m.athleteId],
    firstNames: new Map(f.names.map((n) => [n.athleteId, n.firstName])),
    media: [],
    result: null,
    label,
    opponent: f.opponent,
    audience: "team",
    saveToHighlights: true,
    by: null,
  });
  return (row?.id as string | undefined) ?? null;
}

export const _storyMatchEvents = new Subscription(matchEvents, "assistant-stories-match-events", {
  handler: async (m) => {
    await onStoryMatchEvent(m);
  },
});

export const _storyAwards = new Subscription(awardIssued, "assistant-stories-awards", {
  handler: async (m) => {
    await onStoryAward(m);
  },
});
