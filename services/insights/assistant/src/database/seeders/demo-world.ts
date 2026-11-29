import { newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../lib/authz";
import { guard } from "../../../../../lib/errors";
import { assertDemoSeedAllowed } from "../../../../../lib/seed/tenant-data";
import { checkDraft } from "../../modules/capabilities/functions/checks";
import { saveDraft } from "../../modules/drafts/actions/drafts";
import {
  AssistantMessageRow,
  AssistantThreadRow,
  AssistantWorkflowOptInRow,
  AssistantWorkflowRunRow,
} from "../entities/entities";
import { getOrm } from "../orm";
import { periodKey, WORKFLOW_CAPABILITY } from "../../modules/workflows/functions/rules";

/*
 * Demo world — the caller's saved conversation and morning brief (tenancy/demo-world-platform.ts
 * calls it as the owner). Private; only where the seed policy allows demo data (never
 * production). Written straight to this service's own tables with the "demo" model: no model call,
 * no notification, no child named, no athlete ids (so a consent withdrawal has nothing to forget).
 *
 *   assistant_threads / assistant_messages   one thread: two questions and their checked answers,
 *                                            each answer kept as an `assistant.chat` draft
 *   assistant_workflow_optins                the caller opted in to the coach morning brief
 *   assistant_workflow_runs                  yesterday's brief, sent (its text a `workflow.*` draft)
 *
 * Idempotent: each part is looked up first (the thread by its title, the opt-in and the run by
 * the caller and workflow), so a rerun on any day creates nothing.
 */

const FIRST_QUESTION = "How many sessions are planned this week, and where is attendance lowest?";
/** As the chat titles a thread: the first question's first 60 characters. */
const THREAD_TITLE = FIRST_QUESTION.slice(0, 60);

const TURNS: { question: string; answer: string; toolNames: string[] }[] = [
  {
    question: FIRST_QUESTION,
    answer:
      "There are 34 sessions planned across your branches this week. Attendance has been lowest on Tuesday evenings (78% over the last four weeks); every other day is above 85%.",
    toolNames: ["my_schedule"],
  },
  {
    question: "Draft a short reminder to families about the Tuesday evening sessions.",
    answer:
      "Hi everyone, a quick reminder that Tuesday evening sessions run as usual this week. Please arrive ten minutes early so we can start on time. If your child can't make it, let the coach know in the app. Thank you!",
    toolNames: [],
  },
];

const BRIEF =
  "Good morning. Today: 6 sessions across 2 branches, the first at 16:00. Two coaches are covering an extra group, and one new athlete starts in the U10 squad.";

export interface SeedDemoAssistantResponse {
  thread: boolean;
  optIn: boolean;
  run: boolean;
}

export const seedDemoAssistant = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/assistant/demo/seed-assistant",
    tags: ["writes-as-caller"],
  },
  async (): Promise<SeedDemoAssistantResponse> =>
    guard(async () => {
      assertDemoSeedAllowed();
      const a = tenantCaller();
      const userId = a.userID;
      const orm = await getOrm();
      const out: SeedDemoAssistantResponse = { thread: false, optIn: false, run: false };

      // A saved conversation with two answered questions.
      const hasThread = await withTenant(orm, a, (em) =>
        em.count(AssistantThreadRow, { userId, title: THREAD_TITLE }),
      );
      if (!hasThread) {
        const draftIds: string[] = [];
        for (const t of TURNS)
          draftIds.push(
            await saveDraft(a, {
              capability: "assistant.chat",
              subjectKind: null,
              subjectId: null,
              locale: "en",
              status: "generated",
              content: t.answer,
              checks: checkDraft(t.answer, t.question, "en", 1),
              model: "demo",
              callId: null,
            }),
          );
        await withTenant(orm, a, async (em) => {
          const base = Date.now() - 2 * 3_600_000;
          const at = (i: number) => new Date(base + i * 60_000);
          const last = at(TURNS.length * 2 - 1);
          const thread = em.create(AssistantThreadRow, {
            id: newPublicId("aiThread"),
            tenantId: a.tenantID,
            userId,
            title: THREAD_TITLE,
            titleSource: "question",
            createdAt: at(0),
            updatedAt: last,
            lastMessageAt: last,
          });
          // The thread first: thread_id is a plain column, so one flush would not order the inserts.
          await em.flush();
          TURNS.forEach((t, i) => {
            const common = {
              tenantId: a.tenantID,
              threadId: thread.id,
              userId,
              kind: "message",
              blocks: null,
              status: "done",
              callId: null,
              athleteIds: [],
            };
            em.create(AssistantMessageRow, {
              ...common,
              id: newPublicId("aiMessage"),
              role: "user",
              text: t.question,
              toolNames: [],
              draftId: null,
              createdAt: at(i * 2),
            });
            em.create(AssistantMessageRow, {
              ...common,
              id: newPublicId("aiMessage"),
              role: "assistant",
              text: t.answer,
              toolNames: t.toolNames,
              draftId: draftIds[i]!,
              createdAt: at(i * 2 + 1),
            });
          });
          await em.flush();
        });
        out.thread = true;
      }

      // Opted in to the coach morning brief (in English).
      const hasOptIn = await withTenant(orm, a, (em) =>
        em.count(AssistantWorkflowOptInRow, { userId, kind: "coach_brief" }),
      );
      if (!hasOptIn) {
        await withTenant(orm, a, async (em) => {
          em.create(AssistantWorkflowOptInRow, {
            id: newPublicId("aiWorkflowOptIn"),
            tenantId: a.tenantID,
            userId,
            kind: "coach_brief",
            locale: "en",
            createdAt: new Date(Date.now() - 3 * 86_400_000),
          });
          await em.flush();
        });
        out.optIn = true;
      }

      // Yesterday's brief, sent: the run record and its checked text as a draft.
      const hasRun = await withTenant(orm, a, (em) =>
        em.count(AssistantWorkflowRunRow, { subjectId: userId, kind: "coach_brief" }),
      );
      if (!hasRun) {
        const draftId = await saveDraft(a, {
          capability: WORKFLOW_CAPABILITY.coach_brief,
          subjectKind: null,
          subjectId: null,
          locale: "en",
          status: "generated",
          content: BRIEF,
          checks: checkDraft(BRIEF, "", "en", 1),
          model: "demo",
          callId: null,
        });
        const ranAt = new Date(Date.now() - 86_400_000);
        await withTenant(orm, a, async (em) => {
          em.create(AssistantWorkflowRunRow, {
            id: newPublicId("aiWorkflowRun"),
            tenantId: a.tenantID,
            kind: "coach_brief",
            subjectId: userId,
            periodKey: periodKey("coach_brief", ranAt),
            status: "sent",
            reason: null,
            draftId,
            callId: null,
            createdAt: ranAt,
            updatedAt: ranAt,
          });
          await em.flush();
        });
        out.run = true;
      }

      return out;
    }),
);
