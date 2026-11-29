import { createHash, randomBytes } from "node:crypto";

import {
  ACADEMORIX_ACCENT,
  AI_CONNECTOR_GRANT_DAYS,
  storyCard,
  storyConsentCheck,
  templateCaptions,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../lib/authz";
import { guard } from "../../../../../lib/errors";
import { assertDemoSeedAllowed } from "../../../../../lib/seed/tenant-data";
import {
  AssistantConnectorGrantRow,
  AssistantSavedGuideRow,
  MatchReportRow,
  StoryDraftRow,
} from "../entities/entities";
import { getOrm } from "../orm";

/*
 * Demo world — the four assistant tables the demo world left empty (ACA-1919): an outside
 * assistant consent, a saved AI guide, the coach's Match Day report and an auto story draft for
 * the league fixture the demo seed played (competition/demo-match-day.ts). Private; only where the
 * seed policy allows demo data (never production); called as the academy's owner by
 * tenancy/demo-world-development.ts. Written straight to this service's own tables: no model call,
 * no notification, no AI draft.
 *
 * Fictional only (the lead's rule for ACA-1919): no child is named or tagged anywhere (the story
 * card and captions carry the team and the score, never a name and never the opponent); the
 * connector is an invented app, its token is never made (only the hash of random bytes is kept,
 * as the real grant keeps only a hash); the guide is one step to the home screen.
 *
 * Idempotent: each part is looked up first (the grant by its client id, the guide by its title,
 * the report and the story by the fixture), so a rerun creates nothing.
 */

export interface SeedDemoMatchDayAssistantRequest {
  fixtureId: string | null;
  match: {
    teamId: string;
    teamName: string;
    scopePath: string;
    sportKey: string;
    ours: number;
    theirs: number;
  } | null;
}

export interface SeedDemoMatchDayAssistantResponse {
  connectorGrant: boolean;
  savedGuide: boolean;
  matchReport: boolean;
  storyDraft: boolean;
}

const DEMO_CONNECTOR = { clientId: "demo-planner-app", clientName: "Demo Planner (sample app)" };
const GUIDE_TITLE = "Find today's sessions";
const DAY = 86_400_000;

const reportBody = (teamName: string, ours: number, theirs: number) => {
  const outcome = ours > theirs ? "a win" : ours < theirs ? "a defeat" : "a draw";
  return [
    `${teamName} finished the league match ${ours}–${theirs}, ${outcome}.`,
    "The team kept its shape well in the first half and moved the ball quickly through midfield.",
    "After the break the substitute settled in fast and the pressing improved.",
    "For training this week: finishing from wide areas and defending set pieces.",
  ].join("\n\n");
};

export const seedDemoMatchDayAssistant = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/assistant/demo/seed-match-day",
    tags: ["writes-as-caller"],
  },
  async (req: SeedDemoMatchDayAssistantRequest): Promise<SeedDemoMatchDayAssistantResponse> =>
    guard(async () => {
      assertDemoSeedAllowed();
      const a = tenantCaller();
      const userId = a.userID;
      const orm = await getOrm();
      const now = new Date();
      const out: SeedDemoMatchDayAssistantResponse = {
        connectorGrant: false,
        savedGuide: false,
        matchReport: false,
        storyDraft: false,
      };

      await withTenant(orm, a, async (em) => {
        // The retention sweeps walk known tenants (drafts.ts and the story generator keep it too).
        await em.execute(
          "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
          [fromPublicId("tenant", a.tenantID)],
        );

        // An outside assistant the owner connected (a fictional app; the token is never made).
        if (!(await em.count(AssistantConnectorGrantRow, { clientId: DEMO_CONNECTOR.clientId }))) {
          em.create(AssistantConnectorGrantRow, {
            id: newPublicId("aiConnectorGrant"),
            tenantId: a.tenantID as never,
            userId: userId as never,
            clientId: DEMO_CONNECTOR.clientId,
            clientName: DEMO_CONNECTOR.clientName,
            scopes: ["billing.read"],
            tokenHash: createHash("sha256").update(randomBytes(32)).digest("hex"),
            createdAt: new Date(now.getTime() - 3 * DAY),
            expiresAt: new Date(now.getTime() + (AI_CONNECTOR_GRANT_DAYS - 3) * DAY),
            lastUsedAt: new Date(now.getTime() - DAY),
            revokedAt: null,
          });
          out.connectorGrant = true;
        }

        // A saved AI guide, reviewed and kept by the owner.
        if (!(await em.count(AssistantSavedGuideRow, { title: GUIDE_TITLE }))) {
          em.create(AssistantSavedGuideRow, {
            id: newPublicId("aiSavedGuide"),
            tenantId: a.tenantID as never,
            app: "console",
            title: GUIDE_TITLE,
            plan: {
              title: GUIDE_TITLE,
              steps: [
                {
                  kind: "navigate",
                  route: "home",
                  text: "Today's sessions are on the home screen, with who is coaching each one.",
                },
              ],
            },
            createdBy: userId as never,
            createdAt: new Date(now.getTime() - 2 * DAY),
            archivedAt: null,
          });
          out.savedGuide = true;
        }

        const fixtureId = req.fixtureId;
        const m = req.match;
        if (fixtureId && m) {
          // The coach's Match Day report, approved (kept 7 years: it concerns under-18s).
          if (!(await em.count(MatchReportRow, { fixtureId: fixtureId as never }))) {
            em.create(MatchReportRow, {
              id: newPublicId("matchReportDraft"),
              tenantId: a.tenantID as never,
              fixtureId: fixtureId as never,
              teamId: m.teamId as never,
              teamName: m.teamName,
              role: "coach",
              subjectAthleteId: null,
              locale: "en",
              draftId: null,
              body: reportBody(m.teamName, m.ours, m.theirs),
              status: "approved",
              createdBy: userId as never,
              createdAt: new Date(now.getTime() - 9 * DAY),
              approvedBy: userId as never,
              approvedAt: new Date(now.getTime() - 9 * DAY),
              retainUntil: new Date(now.getTime() + 7 * 365 * DAY),
              updatedAt: new Date(now.getTime() - 9 * DAY),
            });
            out.matchReport = true;
          }

          // A full-time story waiting for the coach: the team and the score only.
          if (!(await em.count(StoryDraftRow, { fixtureId: fixtureId as never }))) {
            const score = { ours: m.ours, theirs: m.theirs };
            const facts = { teamName: m.teamName, score, names: [] as string[] };
            const card = storyCard("full_time", facts, {
              primary: null,
              accent: ACADEMORIX_ACCENT,
            });
            const check = storyConsentCheck({
              tagged: [],
              media: [],
              photoConsented: new Set<string>(),
              at: now.toISOString(),
            });
            em.create(StoryDraftRow, {
              id: newPublicId("storyDraft"),
              tenantId: a.tenantID as never,
              triggerKind: "full_time",
              dedupeKey: `demo:full_time:${fixtureId}`,
              sourceRefs: { fixtureId },
              fixtureId: fixtureId as never,
              teamId: m.teamId as never,
              teamName: m.teamName,
              scopePath: m.scopePath,
              sportKey: m.sportKey,
              template: card.template,
              frame: card.frame,
              card,
              mediaRefs: check.media,
              audience: "team",
              captions: templateCaptions("full_time", facts),
              captionSource: "template",
              draftId: null,
              taggedAthleteIds: check.tagged,
              consentCheck: check,
              saveToHighlights: false,
              status: "needs_approval",
              communityStoryId: null,
              createdBy: null,
              decidedBy: null,
              decidedAt: null,
              createdAt: now,
              updatedAt: now,
            });
            out.storyDraft = true;
          }
        }
        await em.flush();
      });
      return out;
    }),
);
