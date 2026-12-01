import {
  canApproveStory,
  canAutoPublish,
  captionProblem,
  STORY_CAPTION_MAX,
  STORY_EXPIRY_HOURS,
  STORY_KIND,
  STORY_LOCALES,
  storyCard,
  storyConsentCheck,
  storyPostedIntents,
  terminology,
  templateCaptions,
  type SportKey,
  type StoryAudience,
  type StoryCaptions,
  type StoryFacts,
  type StoryLocale,
  type StoryMediaRef,
  type StoryTrigger,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import {
  ai,
  competition,
  config,
  development,
  notifications,
  people,
  safety,
  scheduling,
  settings,
  tenancy,
} from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can } from "#lib/authz";
import { COACH_ROLES } from "#lib/coach-scope";
import type { CreateStoryDraftRequest } from "#lib/contracts/community";
import { hasRoleOn } from "#lib/relations";
import { authAs } from "#lib/synthetic-auth";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { systemPrompt, userPrompt } from "../../capabilities/functions/capabilities.function";
import { checkDraft } from "../../capabilities/functions/checks.function";
import { saveDraft } from "../../drafts/actions/drafts.action";
import {
  StoryDraftRow,
  type StoryDraft,
  type StorySourceRefs,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { residencyRefusal } from "../../ai_consent/functions/policy/residency-api";
import { COMMUNITY_UNAVAILABLE, communityStories } from "../functions/community.function";
import { coded } from "#lib/errors";

/*
 * Auto stories (plan ai-full-scope §17): one moment → one branded story draft.
 *
 *   1. one draft per source moment (the dedupe key): a redelivered event changes nothing;
 *   2. photo consent for every tagged or pictured child (safety): left out, or the media dropped;
 *      a child is named only with that consent;
 *   3. captions: the template's words in en / ar / ru; with `ai.stories.captions` on (and the
 *      academy's AI on) Academorix AI writes them in the families' languages (`stories.caption`,
 *      metered by platform/ai). Only first names of children whose guardians also said yes to
 *      Academorix AI reach the model; an answer that fails the output checks, names the opponent or
 *      a left-out child is held and the template caption stays;
 *   4. a child-free score card auto-posts when the academy turned `stories.autoPublishScoreCards`
 *      on and community stories exist; everything else waits for the team's coach or a media admin.
 *
 * Tenant from the event (subscribers) or AuthData (endpoints), never from a body.
 */

export const STORIES_FLAG = "stories.auto";
export const CAPTIONS_FLAG = "ai.stories.captions";
export const AUTO_PUBLISH_KEY = "stories.autoPublishScoreCards";
export const STORY_CAPTION_CAPABILITY = "stories.caption";

const NIL_USER = toPublicId("user", "00000000-0000-0000-0000-000000000000");
type Caller = AuthData & { tenantID: string };

/** The academy's own system caller for auto stories (no grants: reads only what system jobs may). */
export const storiesSystem = (tenantId: string): Caller =>
  authAs({ tenantID: tenantId, userID: NIL_USER, name: "Academorix stories" }) as Caller;

export const flagOnFor = async (a: AuthData, key: string) =>
  (await config.capabilityFlag({ key }, { authData: a })).on;

/** The academy's `stories.autoPublishScoreCards` (off when unreadable). */
export async function autoPublishAllowed(tenantId: string): Promise<boolean> {
  try {
    const set = await settings.effectiveInternal(
      { scope: "tenant" },
      { authData: storiesSystem(tenantId) },
    );
    return set.entries.find((e) => e.key === AUTO_PUBLISH_KEY)?.value === true;
  } catch {
    return false;
  }
}

/** The team's coach (a coach / head coach grant on its node) or a media admin over it. */
export function canApproveOn(a: AuthData, scopePath: string): boolean {
  return canApproveStory({
    coachOfTeam: COACH_ROLES.some((r) => hasRoleOn(a, r, scopePath)),
    mediaAdmin: can(a, "announcements.send", scopePath),
  });
}

/** The team's families (guardians and adult athletes), from scheduling; none when unknown. */
async function teamFamilies(tenantId: string, teamId: string): Promise<string[]> {
  try {
    const { users } = await scheduling.teamAudience(
      { teamId },
      { authData: storiesSystem(tenantId) },
    );
    return [
      ...new Set(
        users
          .filter((u) => u.relation === "guardian" || u.relation === "self")
          .map((u) => u.userId),
      ),
    ];
  } catch {
    return [];
  }
}

/** English always, plus each language the team's families asked the academy to write in. */
async function familyLocales(tenantId: string, teamId: string): Promise<StoryLocale[]> {
  const fam = await teamFamilies(tenantId, teamId);
  if (!fam.length) return ["en"];
  try {
    const { languages } = await people.contactLanguages(
      { userIds: fam },
      { authData: storiesSystem(tenantId) },
    );
    const more = languages
      .map((l) => l.language.slice(0, 2).toLowerCase())
      .filter(
        (l): l is StoryLocale => l !== "en" && (STORY_LOCALES as readonly string[]).includes(l),
      );
    return ["en", ...new Set(more)];
  } catch {
    return ["en"];
  }
}

export interface StoryInput {
  tenantId: string;
  trigger: StoryTrigger;
  team: { id: string; name: string; scopePath: string; sportKey: string };
  fixtureId: string | null;
  source: StorySourceRefs;
  dedupeKey: string | null;
  score: { ours: number; theirs: number } | null;
  minute: number | null;
  /** Children the story is about (before the consent check). */
  tagged: string[];
  /** First names of the children above (and of those in the media). */
  firstNames: Map<string, string>;
  media: StoryMediaRef[];
  result: string | null;
  label: string | null;
  /** The other team's name, only to refuse a caption that names it. */
  opponent: string | null;
  audience: StoryAudience;
  saveToHighlights: boolean;
  /** The coach who started it (their AuthData runs the AI call), or null for the system. */
  by: Caller | null;
}

const TASK =
  "Write one short, upbeat caption for the academy's community story from the facts: at most two sentences and under 200 characters, at most one emoji, no hashtags. Use only these facts. Name only the children in `names`, by first name; if `names` is empty, name no child. Never mention the other team, an opponent or a score you were not given.";

interface AiCaptions {
  captions: Partial<StoryCaptions>;
  draftId: string | null;
  held: number;
}

async function aiCaptions(
  caller: Caller,
  i: StoryInput,
  facts: StoryFacts,
  allowedNames: { id: string; name: string }[],
  leftOutNames: string[],
): Promise<AiCaptions> {
  const out: AiCaptions = { captions: {}, draftId: null, held: 0 };
  try {
    // ACA-2747: the academy's data region first (aiResidencyVerdict); refused = the template
    // caption, no read and no model call.
    if (await residencyRefusal(caller, "workflow")) return out;
    if (!(await ai.availability({ authData: caller })).on) return out;
    // C9 + the minors rule: a child's first name reaches the model only with an AI "yes" too.
    const aiOk = await aiAllowedAthletes(
      allowedNames.map((n) => n.id),
      caller,
    );
    const names = allowedNames.filter((n) => aiOk.has(n.id)).map((n) => n.name);
    const withheld = allowedNames.filter((n) => !aiOk.has(n.id)).map((n) => n.name);
    const sent = {
      moment: i.trigger,
      teamName: facts.teamName,
      score: facts.score ?? null,
      minute: facts.minute ?? null,
      names,
      result: facts.result ?? null,
      label: facts.label ?? null,
      sportWords: { event: facts.eventWord ?? null, playerOfTheMatch: facts.mvpWord ?? null },
    };
    for (const locale of await familyLocales(i.tenantId, i.team.id)) {
      const prompt = userPrompt(TASK, { facts: sent, records: 1 }, null);
      const res = await ai.generate(
        {
          capability: STORY_CAPTION_CAPABILITY,
          system: systemPrompt(locale),
          prompt,
          maxOutputTokens: 160,
          contextRecords: 1,
        },
        { authData: caller },
      );
      const text = res.text.trim();
      const checks = checkDraft(text, prompt, locale, 1);
      const problem = captionProblem(text, {
        opponents: [i.opponent],
        leftOutNames: [...leftOutNames, ...withheld],
      });
      const ok = checks.pass && !problem && !!text && text.length <= STORY_CAPTION_MAX;
      const draftId = await saveDraft(caller, {
        capability: STORY_CAPTION_CAPABILITY,
        subjectKind: "story",
        subjectId: null,
        locale,
        status: ok ? "generated" : "held",
        content: ok ? text : "",
        checks,
        model: res.model,
        callId: res.id,
      });
      if (!ok) {
        out.held++;
        continue;
      }
      out.captions[locale] = text;
      if (locale === "en") out.draftId = draftId;
    }
  } catch (e) {
    warn("story captions fell back to the template", { error: String(e) });
  }
  return out;
}

/** Create the draft for one moment (or return the one already made for it). */
export async function createStory(i: StoryInput): Promise<StoryDraft | null> {
  const sys = storiesSystem(i.tenantId);
  const caller = i.by ?? sys;
  const orm = await getOrm();
  const t = { tenantID: i.tenantId };
  if (i.dedupeKey) {
    const seen = await withTenant(orm, t, (em) =>
      em.findOne(StoryDraftRow, { dedupeKey: i.dedupeKey }),
    );
    if (seen) return seen;
  }
  const now = new Date();
  const everyone = [...new Set([...i.tagged, ...i.media.flatMap((m) => m.athleteIds)])];
  const photo = everyone.length
    ? new Set((await safety.photoConsents({ athleteIds: everyone }, { authData: sys })).allowed)
    : new Set<string>();
  const check = storyConsentCheck({
    tagged: i.tagged,
    media: i.media,
    photoConsented: photo,
    at: now.toISOString(),
  });
  const allowedNames = check.tagged.flatMap((id) => {
    const name = i.firstNames.get(id);
    return name ? [{ id, name }] : [];
  });
  const leftOutNames = check.leftOut.flatMap((id) => i.firstNames.get(id) ?? []);
  const words = terminology(i.team.sportKey as SportKey);
  const facts: StoryFacts = {
    teamName: i.team.name,
    score: i.score,
    minute: i.minute,
    names: allowedNames.map((n) => n.name),
    result: i.result,
    label: i.label,
    eventWord: words.event.toLowerCase(),
    mvpWord: words.mvp,
  };
  const captions: StoryCaptions = templateCaptions(i.trigger, facts);
  let captionSource: "ai" | "template" = "template";
  let draftId: string | null = null;
  if (await flagOnFor(caller, CAPTIONS_FLAG)) {
    const gen = await aiCaptions(caller, i, facts, allowedNames, leftOutNames);
    for (const [l, text] of Object.entries(gen.captions)) captions[l as StoryLocale] = text;
    if (Object.keys(gen.captions).length) captionSource = "ai";
    draftId = gen.draftId;
  }
  const brand = (await tenancy.tenantSummaries({ ids: [i.tenantId] })).tenants[0]?.brandColor;
  const card = storyCard(i.trigger, facts, { primary: brand ?? null });
  const auto =
    !!communityStories() &&
    canAutoPublish({
      trigger: i.trigger,
      tagged: check.tagged,
      media: check.media,
      namesChild: allowedNames.length > 0,
      academyAllows: await autoPublishAllowed(i.tenantId),
    });
  const row = await withTenant(orm, t, async (em) => {
    // The retention sweep walks known tenants (drafts.ts keeps the same list).
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", i.tenantId)],
    );
    const r = em.create(StoryDraftRow, {
      id: newPublicId("storyDraft"),
      tenantId: i.tenantId as never,
      triggerKind: i.trigger,
      dedupeKey: i.dedupeKey,
      sourceRefs: i.source,
      fixtureId: (i.fixtureId ?? null) as never,
      teamId: i.team.id as never,
      teamName: i.team.name,
      scopePath: i.team.scopePath,
      sportKey: i.team.sportKey,
      template: card.template,
      frame: card.frame,
      card,
      mediaRefs: check.media,
      audience: i.audience,
      captions,
      captionSource,
      draftId: draftId as never,
      taggedAthleteIds: check.tagged,
      consentCheck: check,
      saveToHighlights: i.saveToHighlights,
      status: "needs_approval",
      communityStoryId: null,
      createdBy: (i.by?.userID ?? null) as never,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
    return r;
  }).catch(async (e: unknown) => {
    // A concurrent redelivery made the same moment's draft first: that one stands.
    if (i.dedupeKey && /duplicate key|unique/i.test(String(e)))
      return withTenant(orm, t, (em) => em.findOne(StoryDraftRow, { dedupeKey: i.dedupeKey }));
    throw e;
  });
  if (!row || !auto || row.status !== "needs_approval") return row;
  try {
    return await postStory(row.id as string, i.tenantId, null);
  } catch (e) {
    warn("auto story stayed in the queue", { error: String(e) });
    return row;
  }
}

export const STORY_CONSENT_WITHDRAWN =
  "A child in this story can't be named: their photo consent was withdrawn or never given. Edit every caption that names them, then approve again.";

type FirstNames = { athletes: { athleteId: string; firstName: string }[] };
const noNames: FirstNames = { athletes: [] };

/**
 * Photo consent again, at the moment of posting (a draft waits up to 90 days, and a guardian may
 * withdraw in between): every tagged or pictured child is checked against safety now. A child
 * who lost consent is taken out of the stored draft — tag, card name and every photo they are in
 * — and added to the left-out list. Then no caption in any language may name a left-out child
 * (withdrawn now, or left out when the draft was made): if one does, nothing is posted and the
 * coach edits it (the edit's own check refuses their name). Fails closed: a consent or name read
 * that fails posts nothing.
 */
async function recheckConsent(row: StoryDraft): Promise<StoryDraft> {
  const tenantId = row.tenantId as string;
  const sys = storiesSystem(tenantId);
  const teamId = row.teamId as string;
  const everyone = [
    ...new Set([...row.taggedAthleteIds, ...row.mediaRefs.flatMap((m) => m.athleteIds)]),
  ];
  const photo = new Set(
    everyone.length
      ? (await safety.photoConsents({ athleteIds: everyone }, { authData: sys })).allowed
      : [],
  );
  const withdrawn = everyone.filter((id) => !photo.has(id));
  let saved = row;
  if (withdrawn.length) {
    const check = storyConsentCheck({
      tagged: row.taggedAthleteIds,
      media: row.mediaRefs,
      photoConsented: photo,
      at: new Date().toISOString(),
    });
    const kept = check.tagged.length
      ? await development.storyTeamFacts({ teamId, athleteIds: check.tagged }, { authData: sys })
      : noNames;
    const keptNames = new Set(kept.athletes.map((x) => x.firstName));
    saved = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const r = await em.findOneOrFail(StoryDraftRow, { id: row.id });
      r.taggedAthleteIds = check.tagged;
      r.mediaRefs = check.media;
      r.card = { ...r.card, names: r.card.names.filter((n) => keptNames.has(n)) };
      r.consentCheck = {
        ...check,
        leftOut: [...new Set([...r.consentCheck.leftOut, ...check.leftOut])],
        droppedMedia: r.consentCheck.droppedMedia + check.droppedMedia,
      };
      r.updatedAt = new Date();
      await em.flush();
      return r;
    });
  }
  const leftOut = saved.consentCheck.leftOut;
  if (!leftOut.length) return saved;
  const [kept, gone] = await Promise.all([
    saved.taggedAthleteIds.length
      ? development.storyTeamFacts(
          { teamId, athleteIds: [...saved.taggedAthleteIds] },
          { authData: sys },
        )
      : Promise.resolve(noNames),
    development.storyTeamFacts({ teamId, athleteIds: [...leftOut] }, { authData: sys }),
  ]);
  const keptNames = new Set(kept.athletes.map((x) => x.firstName));
  const goneNames = gone.athletes.map((x) => x.firstName).filter((n) => !keptNames.has(n));
  const named = Object.values(saved.captions).some(
    (c) => !!c && captionProblem(c, { opponents: [], leftOutNames: goneNames }) !== null,
  );
  // A child withdrawn just now whose name can't be read any more (left the team) can't be
  // checked for: hold this once, so the coach reads the captions before approving again.
  const unread = withdrawn.filter((id) => !gone.athletes.some((x) => x.athleteId === id));
  if (named || unread.length)
    throw coded.failedPrecondition("assistant_story_consent_withdrawn", STORY_CONSENT_WITHDRAWN);
  return saved;
}

/** Hand an open draft to community (approved by `by`, or auto-posted when null). */
export async function postStory(
  id: string,
  tenantId: string,
  by: Caller | null,
): Promise<StoryDraft> {
  const c = communityStories();
  if (!c) throw coded.failedPrecondition("assistant_community_unavailable", COMMUNITY_UNAVAILABLE);
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const row = await recheckConsent(
    await withTenant(orm, t, (em) => em.findOneOrFail(StoryDraftRow, { id: id as never })),
  );
  const req: CreateStoryDraftRequest = {
    version: 1,
    idempotencyKey: row.id as string,
    source: { service: "assistant", draftId: row.id as string, trigger: row.triggerKind },
    card: { ...row.card, names: [...row.card.names] },
    media: row.mediaRefs.map((m) => ({ fileId: m.fileId, athleteIds: [...m.athleteIds] })),
    captions: Object.fromEntries(Object.entries(row.captions).filter(([, v]) => !!v?.trim())),
    audience: {
      kind: row.audience === "academy" ? "academy" : "team",
      teamId: row.teamId as string,
      scopePath: row.scopePath,
    },
    expiresInHours: STORY_EXPIRY_HOURS,
    taggedAthleteIds: [...row.taggedAthleteIds],
    saveToHighlights: row.saveToHighlights,
    approvedBy: by?.userID ?? null,
    consentCheckedAt: row.consentCheck.checkedAt,
  };
  const res = await c.createStoryDraft(req, { authData: by ?? storiesSystem(tenantId) });
  const saved = await withTenant(orm, t, async (em) => {
    const r = await em.findOneOrFail(StoryDraftRow, { id: id as never });
    const at = new Date();
    r.status = by ? "approved" : "auto_posted";
    r.communityStoryId = res.storyId;
    r.decidedBy = (by?.userID ?? null) as never;
    r.decidedAt = at;
    r.updatedAt = at;
    await em.flush();
    return r;
  });
  await recordAudit(by ?? storiesSystem(tenantId), tenantId, {
    action: by ? "story_draft.approved" : "story_draft.auto_posted",
    scopePath: saved.scopePath,
    target: { type: "team", id: saved.teamId as string, label: saved.teamName },
    changes: [
      { field: "draft", after: saved.id as string, class: "internal" },
      { field: "trigger", after: saved.triggerKind, class: "internal" },
      { field: "tagged", after: String(saved.taggedAthleteIds.length), class: "internal" },
      { field: "media", after: String(saved.mediaRefs.length), class: "internal" },
    ],
    idempotencyKey: `story:${saved.id as string}:posted`,
  });
  await notifyPosted(saved);
  return saved;
}

/** Full time → the team's families (no name); a milestone → the child's own people. */
async function notifyPosted(row: StoryDraft): Promise<number> {
  const trigger = row.triggerKind as StoryTrigger;
  if (trigger !== "full_time" && trigger !== "milestone") return 0;
  const tenantId = row.tenantId as string;
  const sys = storiesSystem(tenantId);
  const fixtureId = (row.fixtureId as string | null) ?? null;
  let child: Parameters<typeof storyPostedIntents>[0]["child"] = null;
  if (trigger === "milestone") {
    const athleteId = row.sourceRefs.athleteId ?? null;
    if (athleteId && fixtureId) {
      const f = await competition
        .matchFacts({ tenantId, fixtureId, audienceOf: athleteId })
        .catch(() => null);
      const named = row.taggedAthleteIds.includes(athleteId) ? (row.card.names[0] ?? null) : null;
      if (f?.audience)
        child = {
          athleteId,
          firstName: named,
          recipientUserIds: [
            ...f.audience.guardianUserIds,
            ...(f.audience.selfUserId ? [f.audience.selfUserId] : []),
          ],
        };
    }
  }
  const intents = storyPostedIntents({
    draftId: row.id as string,
    trigger,
    fixtureId,
    teamName: row.teamName,
    at: new Date().toISOString(),
    child,
    teamFamilies: trigger === "full_time" ? await teamFamilies(tenantId, row.teamId as string) : [],
  });
  if (!intents.length) return 0;
  try {
    await notifications.emitIntents({ intents: intents as never }, { authData: sys });
  } catch (e) {
    warn("story notice not delivered", { error: String(e) });
  }
  return intents.length;
}

export const isAthleteStory = (trigger: StoryTrigger) =>
  STORY_KIND[trigger] === "milestone" ||
  STORY_KIND[trigger] === "spotlight" ||
  STORY_KIND[trigger] === "result";
