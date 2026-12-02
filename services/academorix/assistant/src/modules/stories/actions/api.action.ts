import {
  captionProblem,
  COACH_STARTED_TRIGGERS,
  isOpenStory,
  isStoryTrigger,
  STORY_AUDIENCES,
  STORY_CAPTION_MAX,
  STORY_EXPIRY_HOURS,
  STORY_KIND,
  STORY_LOCALES,
  type StoryAudience,
  type StoryLocale,
  type StoryMediaRef,
  type StoryTrigger,
} from "@academorix/domain";
import { tryFromPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { competition, development, files, safety, studio } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { COACH_ROLES } from "#lib/coach-scope";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { StoryDraftRow, type StoryDraft } from "../../../database/entities/entities";
import { specialTerms } from "../../capabilities/functions/checks.function";
import { assertNotMinorAthlete } from "../../ai_consent/functions/minors.function";
import { getOrm } from "../../../database/orm";
import { communityStories } from "../functions/community.function";
import {
  autoPublishAllowed,
  canApproveOn,
  createStory,
  flagOnFor,
  isAthleteStory,
  postStory,
  STORIES_FLAG,
  storiesSystem,
} from "../services/generator.service";

/*
 * Auto stories (plan ai-full-scope §17): the approval queue.
 *
 *   GET   /assistant/stories/drafts               drafts the caller may decide (team coach / media admin)
 *   POST  /assistant/stories/drafts               a coach starts one (player of the match, a result,
 *                                                 a training highlight, the Studio drill of the week)
 *   PATCH /assistant/stories/drafts/:id           captions, audience, save to highlights
 *   POST  /assistant/stories/drafts/:id/approve   hand it to community stories (typed contract)
 *   POST  /assistant/stories/drafts/:id/discard
 *
 * Every endpoint answers not_found while `stories.auto` is off for the academy. Who may decide is
 * the server's: a coach / head coach grant on the team's node, or `announcements.send` over it (a
 * media admin); families see nothing here. Tenant from AuthData only.
 */

const notFound = () => coded.notFound("assistant_story_draft_not_found", "story draft not found");
const MAX_MEDIA = 4;
/** The files purpose a story's photo or clip is uploaded as (platform/files). */
export const STORY_MEDIA_PURPOSE = "story_media";
export const STORY_MEDIA_REFUSED =
  "A story's photo or clip must be your own upload for a story (an image or a video)";
export const CAPTION_SPECIAL = "Stories never carry health, injury or safeguarding details";

/**
 * A story's media are the caller's own `story_media` image or video uploads in this academy that
 * finished uploading and were not quarantined (files answers in the caller's tenant only). Any
 * other file — another slot's document, a message attachment, someone else's upload — is refused.
 */
async function assertOwnStoryMedia(a: AuthData, fileIds: readonly string[]): Promise<void> {
  if (!fileIds.length) return;
  const { files: found } = await files.fileInfo({ fileIds: [...new Set(fileIds)] });
  const ok =
    found.length === new Set(fileIds).size &&
    found.every(
      (f) =>
        f.purpose === STORY_MEDIA_PURPOSE &&
        f.uploadedBy === a.userID &&
        (f.mime.startsWith("image/") || f.mime.startsWith("video/")) &&
        f.status !== "pending" &&
        f.status !== "infected" &&
        f.status !== "unscannable",
    );
  if (!ok) throw coded.invalidArgument("assistant_story_media_refused", STORY_MEDIA_REFUSED);
}

// --- wire -------------------------------------------------------------------------------------------

export interface StoryCaptionsWire {
  en: string;
  ar: string;
  ru: string;
}

export interface StoryCardWire {
  template: string;
  frame: string;
  frameBrand: string;
  illustration: string;
  layout: string;
  colors: { background: string; ink: string; accent: string };
  teamName: string;
  score: { ours: number; theirs: number } | null;
  /** First names the consent check allowed. */
  names: string[];
  result: string | null;
  label: string | null;
}

export interface StoryMediaWire {
  fileId: string;
  athleteIds: string[];
}

export interface StoryDraftWire {
  id: string;
  /** lineup_confirmed | goal | half_time | full_time | player_of_match | milestone | … */
  trigger: string;
  /** lineup | moment | score_card | spotlight | milestone | result | highlight | drill */
  kind: string;
  /** draft | needs_approval | approved | auto_posted | discarded */
  status: string;
  teamId: string;
  teamName: string;
  fixtureId: string | null;
  card: StoryCardWire;
  captions: StoryCaptionsWire;
  /** ai | template | edited */
  captionSource: string;
  /** team | academy */
  audience: string;
  taggedAthleteIds: string[];
  media: StoryMediaWire[];
  /** Counts only: who was kept, left out for want of photo consent, and photos dropped. */
  consentCheck: { tagged: number; leftOut: number; droppedMedia: number; checkedAt: string };
  saveToHighlights: boolean;
  expiresInHours: number;
  communityStoryId: string | null;
  /** The captions were written by Academorix AI (the apps show the AI draft label). */
  aiGenerated: boolean;
  createdAt: string;
  decidedAt: string | null;
}

export interface StoryDraftsWire {
  drafts: StoryDraftWire[];
  /** The caller decides drafts somewhere (team coach or media admin). */
  canApprove: boolean;
  /** The academy's `stories.autoPublishScoreCards`. */
  autoPublishScoreCards: boolean;
  /** Community stories exist (approving hands the story over); false until that service is live. */
  communityReady: boolean;
}

const captionsOf = (c: Record<string, string>): StoryCaptionsWire => ({
  en: c.en ?? "",
  ar: c.ar ?? "",
  ru: c.ru ?? "",
});

export const wireOf = (r: StoryDraft): StoryDraftWire => ({
  id: r.id as string,
  trigger: r.triggerKind,
  kind: isStoryTrigger(r.triggerKind) ? STORY_KIND[r.triggerKind] : "moment",
  status: r.status,
  teamId: r.teamId as string,
  teamName: r.teamName,
  fixtureId: (r.fixtureId as string | null) ?? null,
  card: { ...r.card, names: [...r.card.names] },
  captions: captionsOf(r.captions),
  captionSource: r.captionSource,
  audience: r.audience,
  taggedAthleteIds: [...r.taggedAthleteIds],
  media: r.mediaRefs.map((m) => ({ fileId: m.fileId, athleteIds: [...m.athleteIds] })),
  consentCheck: {
    tagged: r.consentCheck.tagged.length,
    leftOut: r.consentCheck.leftOut.length,
    droppedMedia: r.consentCheck.droppedMedia,
    checkedAt: r.consentCheck.checkedAt,
  },
  saveToHighlights: r.saveToHighlights,
  expiresInHours: STORY_EXPIRY_HOURS,
  communityStoryId: r.communityStoryId ?? null,
  aiGenerated: r.captionSource === "ai",
  createdAt: r.createdAt.toISOString(),
  decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
});

/** Holds a coach grant or `announcements.send` anywhere: may decide drafts on some team. */
const decidesSomewhere = (a: AuthData) =>
  a.grants.some(
    (g) =>
      (g.role !== null && COACH_ROLES.includes(g.role)) ||
      can(a, "announcements.send", g.scopePath),
  );

async function openFlag(a: AuthData) {
  if (!(await flagOnFor(a, STORIES_FLAG))) throw notFound();
}

async function loadDecidable(a: AuthData & { tenantID: string }, id: string): Promise<StoryDraft> {
  if (!tryFromPublicId("storyDraft", id)) throw notFound();
  const row = await withTenant(await getOrm(), a, (em) =>
    em.findOne(StoryDraftRow, { id: id as never }),
  );
  if (!row) throw notFound();
  if (!canApproveOn(a, row.scopePath))
    throw coded.permissionDenied(
      "assistant_only_teams_coach_or_media_admin_decides",
      "Only the team's coach or a media admin decides this story",
    );
  if (!isOpenStory(row.status))
    throw coded.failedPrecondition(
      "assistant_this_story_was_already",
      `This story was already ${row.status.replace("_", " ")}`,
    );
  return row;
}

// --- list -------------------------------------------------------------------------------------------

export const storyDrafts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/stories/drafts" },
  async (req: {
    /** open (default) | decided | all */
    status?: Query<string, "status">;
    fixtureId?: Query<string, "fixtureId">;
  }): Promise<StoryDraftsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await openFlag(a);
      const base = {
        autoPublishScoreCards: await autoPublishAllowed(a.tenantID),
        communityReady: !!communityStories(),
      };
      if (!decidesSomewhere(a)) return { drafts: [], canApprove: false, ...base };
      const which = req.status ?? "open";
      const status =
        which === "decided"
          ? { $in: ["approved", "auto_posted", "discarded"] }
          : which === "all"
            ? undefined
            : { $in: ["draft", "needs_approval"] };
      const fixtureId = req.fixtureId?.trim() || null;
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          StoryDraftRow,
          {
            ...(status ? { status } : {}),
            ...(fixtureId ? { fixtureId: fixtureId as never } : {}),
          },
          { orderBy: { createdAt: "desc" }, limit: 200 },
        ),
      );
      return {
        drafts: rows.filter((r) => canApproveOn(a, r.scopePath)).map(wireOf),
        canApprove: true,
        ...base,
      };
    }),
);

// --- create (coach-started) -------------------------------------------------------------------------

interface CreateStoryRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** player_of_match | swimming_pb | athletics_time | belt_grading | gymnastics_medal | tournament_win | training_highlight | drill_of_week */
  trigger: string;
  teamId: string;
  /** The children the story is about (the team's own; consent decides what is shown). */
  athleteIds?: string[];
  /** The coach's own photos / clips: file slots and who is in each (at most 4). */
  media?: StoryMediaWire[];
  /** The result in its own words ("1:02.45", "Yellow belt", "Gold"). */
  result?: string | null;
  /** A tournament's name. */
  label?: string | null;
  /** drill_of_week: a Studio drill the caller can see. */
  drillId?: string | null;
  /** player_of_match: the fixture (its score joins the card). */
  fixtureId?: string | null;
  audience?: string | null;
  saveToHighlights?: boolean;
}

export const createStoryDraft = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/assistant/stories/drafts" },
  async (req: CreateStoryRequest): Promise<StoryDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      await openFlag(a);
      const trigger = req.trigger as StoryTrigger;
      if (!isStoryTrigger(req.trigger) || !COACH_STARTED_TRIGGERS.includes(trigger))
        throw coded.invalidArgument(
          "assistant_this_kind_of_story_is_drafted_from",
          "This kind of story is drafted from the match log",
        );
      const audience = (req.audience ?? "team") as StoryAudience;
      if (!(STORY_AUDIENCES as readonly string[]).includes(audience))
        throw coded.invalidArgument(
          "assistant_audience_is_team_or_academy",
          "The audience is the team or the academy",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createStoryDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const media: StoryMediaRef[] = (req.media ?? []).map((m) => ({
            fileId: m.fileId,
            athleteIds: [...new Set(m.athleteIds)],
          }));
          if (media.length > MAX_MEDIA)
            throw coded.invalidArgument(
              "assistant_at_most_photos_or_clips",
              `At most ${MAX_MEDIA} photos or clips`,
            );
          if (media.some((m) => !tryFromPublicId("file", m.fileId)))
            throw coded.invalidArgument(
              "assistant_media_are_files_uploaded_to_academy",
              "Media are files uploaded to the academy",
            );
          await assertOwnStoryMedia(
            a,
            media.map((m) => m.fileId),
          );
          if (trigger === "training_highlight" && !media.length)
            throw coded.invalidArgument("assistant_add_photo_or_clip", "Add the photo or clip");
          const tagged = [...new Set(req.athleteIds ?? [])];
          if (isAthleteStory(trigger) && !tagged.length)
            throw coded.invalidArgument(
              "assistant_choose_athlete_this_story_is_about",
              "Choose the athlete this story is about",
            );
          const result = req.result?.trim() || null;
          if (STORY_KIND[trigger] === "result" && !result)
            throw coded.invalidArgument("assistant_add_result", "Add the result");
          if ((result?.length ?? 0) > 60 || (req.label?.trim().length ?? 0) > 80)
            throw coded.invalidArgument(
              "assistant_keep_result_and_title_short",
              "Keep the result and title short",
            );
          const everyone = [...new Set([...tagged, ...media.flatMap((m) => m.athleteIds)])];
          const facts = await development
            .storyTeamFacts({ teamId: req.teamId, athleteIds: everyone })
            .catch((e: unknown) => {
              if ((e as { code?: string }).code === "not_found") throw notFound();
              throw e;
            });
          if (!canApproveOn(a, facts.team.scopePath))
            throw coded.permissionDenied(
              "assistant_only_teams_coach_or_media_admin_starts",
              "Only the team's coach or a media admin starts a story",
            );
          await assertNotMinorAthlete(a);
          const names = new Map(facts.athletes.map((x) => [x.athleteId, x.firstName]));
          if (everyone.some((id) => !names.has(id)))
            throw coded.invalidArgument(
              "assistant_tag_only_athletes_on_this_team",
              "Tag only athletes on this team",
            );
          let label = req.label?.trim() || null;
          if (trigger === "drill_of_week") {
            const { drills } = await studio.studioDrills({});
            const d = drills.find((x) => x.id === req.drillId);
            if (!d)
              throw coded.invalidArgument(
                "assistant_choose_drill_from_studio",
                "Choose a drill from Studio",
              );
            label = d.title;
          }
          let score: { ours: number; theirs: number } | null = null;
          let opponent: string | null = null;
          const fixtureId = req.fixtureId?.trim() || null;
          if (fixtureId) {
            const f = await competition
              .matchFacts({ tenantId: a.tenantID, fixtureId })
              .catch(() => null);
            if (!f || f.teamId !== facts.team.id)
              throw coded.invalidArgument(
                "assistant_that_match_is_not_this_teams",
                "That match is not this team's",
              );
            score = { ours: f.state.ours, theirs: f.state.theirs };
            opponent = f.opponent;
          }
          const row = await createStory({
            tenantId: a.tenantID,
            trigger,
            team: facts.team,
            fixtureId,
            source: {
              fixtureId,
              drillId: req.drillId ?? null,
              athleteId: isAthleteStory(trigger) ? (tagged[0] ?? null) : null,
            },
            dedupeKey: null,
            score,
            minute: null,
            tagged,
            firstNames: names,
            media,
            result,
            label,
            opponent,
            audience,
            saveToHighlights: req.saveToHighlights ?? false,
            by: a,
          });
          if (!row) throw notFound();
          return wireOf(row);
        },
      );
    }),
);

// --- edit -------------------------------------------------------------------------------------------

/**
 * Names a caption may not carry: every child on the team without photo consent now (read from
 * safety on every edit, so a withdrawal counts at once), the children this story left out, and
 * the other team's. A first name a tagged child with consent shares stays usable.
 */
async function forbidden(a: AuthData & { tenantID: string }, row: StoryDraft) {
  const teamId = row.teamId as string;
  const leftOut = row.consentCheck.leftOut;
  const [squad, gone] = await Promise.all([
    development.storyTeamFacts({ teamId, athleteIds: [], allEnrolled: true }),
    leftOut.length
      ? development
          .storyTeamFacts({ teamId, athleteIds: leftOut })
          .catch(() => ({ athletes: [] as { athleteId: string; firstName: string }[] }))
      : Promise.resolve({ athletes: [] as { athleteId: string; firstName: string }[] }),
  ]);
  const ids = squad.athletes.map((x) => x.athleteId);
  // Fail closed: a consent read that fails refuses the edit.
  const photo = new Set(
    ids.length
      ? (await safety.photoConsents({ athleteIds: ids }, { authData: storiesSystem(a.tenantID) }))
          .allowed
      : [],
  );
  const tagged = new Set(row.taggedAthleteIds);
  const usable = new Set(
    squad.athletes
      .filter((x) => tagged.has(x.athleteId) && photo.has(x.athleteId))
      .map((x) => x.firstName),
  );
  const names = [
    ...squad.athletes.filter((x) => !photo.has(x.athleteId)).map((x) => x.firstName),
    ...gone.athletes.map((x) => x.firstName),
  ].filter((n) => !usable.has(n));
  const fixtureId = (row.fixtureId as string | null) ?? null;
  const opponent = fixtureId
    ? ((await competition.matchFacts({ tenantId: a.tenantID, fixtureId }).catch(() => null))
        ?.opponent ?? null)
    : null;
  return { opponents: [opponent], leftOutNames: names };
}

export const editStoryDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/assistant/stories/drafts/:id",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    captions?: { en?: string | null; ar?: string | null; ru?: string | null };
    audience?: string | null;
    saveToHighlights?: boolean | null;
  }): Promise<StoryDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      await openFlag(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "editStoryDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await loadDecidable(a, req.id);
          const next: Record<string, string> = { ...row.captions };
          const changed: string[] = [];
          if (req.captions) {
            const rules = await forbidden(a, row);
            for (const l of STORY_LOCALES as readonly StoryLocale[]) {
              const v = req.captions[l];
              if (v === undefined || v === null) continue;
              const text = v.trim();
              if (text.length > STORY_CAPTION_MAX)
                throw coded.invalidArgument(
                  "assistant_keep_captions_under_characters",
                  `Keep captions under ${STORY_CAPTION_MAX} characters`,
                );
              if (text && specialTerms(text).length)
                throw coded.invalidArgument("assistant_caption_special", CAPTION_SPECIAL);
              const problem = text ? captionProblem(text, rules) : null;
              if (problem === "opponent_named")
                throw coded.invalidArgument(
                  "assistant_stories_never_name_other_team",
                  "Stories never name the other team",
                );
              if (problem)
                throw coded.invalidArgument(
                  "assistant_child_without_photo_consent_cant_be_named",
                  "A child without photo consent can't be named in a story",
                );
              if (l === "en" && !text)
                throw coded.invalidArgument(
                  "assistant_keep_english_caption",
                  "Keep the English caption",
                );
              next[l] = text;
              changed.push(`caption.${l}`);
            }
          }
          if (req.audience != null) {
            if (!(STORY_AUDIENCES as readonly string[]).includes(req.audience))
              throw coded.invalidArgument(
                "assistant_audience_is_team_or_academy",
                "The audience is the team or the academy",
              );
            changed.push("audience");
          }
          if (req.saveToHighlights != null) changed.push("saveToHighlights");
          const saved = await withTenant(await getOrm(), a, async (em) => {
            const r = await em.findOneOrFail(StoryDraftRow, { id: row.id });
            if (req.captions) {
              r.captions = next;
              r.captionSource = "edited";
            }
            if (req.audience != null) r.audience = req.audience;
            if (req.saveToHighlights != null) r.saveToHighlights = req.saveToHighlights;
            r.updatedAt = new Date();
            await em.flush();
            return r;
          });
          await recordAudit(a, a.tenantID, {
            action: "story_draft.edited",
            scopePath: saved.scopePath,
            target: { type: "team", id: saved.teamId as string, label: saved.teamName },
            changes: [
              { field: "draft", after: saved.id as string, class: "internal" },
              { field: "fields", after: changed.join(",") || "none", class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return wireOf(saved);
        },
      );
    }),
);

// --- approve / discard ------------------------------------------------------------------------------

export const approveStoryDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/stories/drafts/:id/approve",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<StoryDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      await openFlag(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "approveStoryDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await loadDecidable(a, req.id);
          return wireOf(await postStory(row.id as string, a.tenantID, a));
        },
      );
    }),
);

export const discardStoryDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/stories/drafts/:id/discard",
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<StoryDraftWire> =>
    guard(async () => {
      const a = tenantCaller();
      await openFlag(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "discardStoryDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await loadDecidable(a, req.id);
          const saved = await withTenant(await getOrm(), a, async (em) => {
            const r = await em.findOneOrFail(StoryDraftRow, { id: row.id });
            const at = new Date();
            r.status = "discarded";
            r.decidedBy = a.userID as never;
            r.decidedAt = at;
            r.updatedAt = at;
            await em.flush();
            return r;
          });
          await recordAudit(a, a.tenantID, {
            action: "story_draft.discarded",
            scopePath: saved.scopePath,
            target: { type: "team", id: saved.teamId as string, label: saved.teamName },
            changes: [
              { field: "draft", after: saved.id as string, class: "internal" },
              { field: "trigger", after: saved.triggerKind, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return wireOf(saved);
        },
      );
    }),
);
