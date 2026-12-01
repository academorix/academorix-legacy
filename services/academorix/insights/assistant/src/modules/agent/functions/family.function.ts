import { RecordHandle } from "@academorix/domain";
import { attendance, commerce, player_development as development, people, scheduling } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "#lib/auth-data";
import { aiAllowedAthletes, assertAiConsent } from "../../ai_consent/functions/ai-consent.function";
import { logAiAccess } from "../../assistant/services/ai-access-log.service";
import type { ReadTool } from "../../chat/functions/types.function";
import { familyTasks, progressFacts } from "./family-rule.function";
import { record } from "./read.function";

/*
 * The family's phase 4 tools (plan ai-full-scope §2, flag `ai.personas.family`, off everywhere).
 * Read AS THE CALLER through each service's own family endpoints, so a guardian reads exactly
 * their wallet and their children; only children with AI consent appear (C9). Pure rules in
 * family-rule.ts.
 *
 *   my_tasks        "what do I need to do?": open invoices (the answer offers a pay_invoice
 *                   action: the person pays on the pay screen themselves) and RSVPs waiting
 *                   (an open_record action on the session). Nothing is done for them.
 *   child_progress  one child's attendance and goals in plain words (the reply is in the
 *                   person's language); never a score or a ranking of the child.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const DAY = 86_400_000;

export function familyTools(a: Caller): ReadTool[] {
  return [
    {
      kind: "read",
      name: "my_tasks",
      description:
        "What the person needs to do soon, soonest first: open invoices (with the amount due; offer a pay_invoice action, the person pays on the pay screen) and sessions whose RSVP is still waiting (offer an open_record action). Children without AI consent are only counted.",
      audiences: ["family"],
      input: z.object({}).strict(),
      run: async (_i, ctx) => {
        const now = new Date();
        const fam = await people.family({ authData: a });
        const ids = fam.children.map((c) => c.athlete.id);
        const allowed = ids.length ? await aiAllowedAthletes(ids, a) : new Set<string>();
        const [{ invoices }, events] = await Promise.all([
          commerce.myInvoices({ authData: a }),
          scheduling
            .events(
              {
                from: now.toISOString(),
                to: new Date(now.getTime() + 14 * DAY).toISOString(),
                view: "family",
              },
              { authData: a },
            )
            .then((r) => r.items)
            .catch(() => []),
        ]);
        const f = familyTasks(
          invoices,
          events,
          allowed,
          new Map(fam.children.map((c) => [c.athlete.id, c.athlete.firstName])),
          (r) => ctx.handles.add(r),
          now,
        );
        await logAiAccess(a, f.athleteIds, "schedule");
        return { model: f.model, raw: f.raw, records: f.model.tasks.length };
      },
    },
    {
      kind: "read",
      name: "child_progress",
      description:
        "One child's progress (child handle from children): attendance rate and counts, and their active goals' kinds with their pace in plain words. Explain it simply in the person's language; never score, grade or compare the child.",
      audiences: ["family"],
      input: z.object({ child: RecordHandle }).strict(),
      run: async (i, ctx) => {
        const child = record(ctx, (i as { child: string }).child, "athlete");
        await assertAiConsent(child.id, a); // C9
        const fam = await people.family({ authData: a });
        const mine = fam.children.find((c) => c.athlete.id === child.id);
        if (!mine) throw new Error("That child isn't one of yours.");
        const [att, goals] = await Promise.all([
          attendance.athleteAttendance({ athleteId: child.id }, { authData: a }).catch(() => null),
          development.athleteGoals({ athleteId: child.id }, { authData: a }).catch(() => null),
        ]);
        const model = progressFacts(
          { firstName: mine.athlete.firstName, age: mine.age },
          att,
          goals,
        );
        await logAiAccess(a, [child.id], "progress");
        return { model, raw: model, records: 1 + (att ? 1 : 0) + (goals ? 1 : 0) };
      },
    },
  ];
}
