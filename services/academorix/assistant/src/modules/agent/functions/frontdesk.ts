import { frontdesk, people, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { assertConfirmed, writeKey } from "../../chat/services/confirmations.service";
import type { AgentTool } from "../../chat/functions/types.function";
import {
  checkinFacts,
  draftFromSubject,
  leadDraft,
  leadPreviewLines,
  leadSubject,
  todaysSessionsFacts,
  trialRefusal,
  trialsTodayFacts,
  trialSubject,
} from "./frontdesk-rule";
import { leadHandle } from "./owner-desk-rule";
import { record } from "./read.function";
import { LeadInput, NoInput, TrialInput } from "./role-inputs";
import { localDay } from "./role-facts";
import { auditToolWrite } from "./write-audit.function";

/*
 * The front desk role tools (ACA-2722, plan ai-surface §5), only with `ai.tools.roleSet` and
 * `ai.personas.frontdesk` on, for a caller holding the front desk role. Reads call scheduling,
 * people and the front desk station AS THE CALLER (each checks its own permission and module);
 * the writes call people's own lead endpoints AS THE CALLER, only with a `ConfirmedWrite` made
 * from the person's press on the approval card, with the token's Idempotency-Key (a replay runs
 * once). The pure rules are frontdesk-rule.ts.
 *
 *   todays_sessions  the schedule board for the academy's own day
 *   trials_today     today's trial sessions, the leads booked into them, the next week's open ones
 *   checkin_list     the check-in station's counts (front desk `reception.checkin`)
 *   book_trial       WRITE: people `bookTrial` (a lead into a trial session with a seat left)
 *   register_lead    WRITE: people `createLead`, marketing consent always false
 */

type Caller = AuthData & { tenantID: string; userID: string };

const DAY = 86_400_000;

export function frontdeskTools(a: Caller, clock: () => Date = () => new Date()): AgentTool[] {
  async function board(now: Date) {
    return scheduling.scheduleBoard(
      {
        from: new Date(now.getTime() - DAY).toISOString(),
        to: new Date(now.getTime() + DAY).toISOString(),
      },
      { authData: a },
    );
  }

  return [
    {
      kind: "read",
      name: "todays_sessions",
      description:
        "Today's sessions at the academy (its own day and time zone), earliest first: title, kind, status, team, start, end, venue, athletes expected and RSVPs confirmed, each with a handle for session_details.",
      audiences: ["frontdesk"],
      input: NoInput,
      run: async (_i, ctx) => {
        const now = clock();
        const b = await board(now);
        const day = localDay(now.toISOString(), b.timeZone);
        const f = todaysSessionsFacts(b.sessions, day, b.timeZone, (r) => ctx.handles.add(r));
        return { model: f.model, raw: f.raw, records: f.model.sessions.length };
      },
    },
    {
      kind: "read",
      name: "trials_today",
      description:
        "Today's trial sessions with seats booked and left, the leads booked into them by the contact's first name, and the next 7 days' trial sessions that still have seats (handles for book_trial). Never a child's name or contact details.",
      audiences: ["frontdesk"],
      input: NoInput,
      run: async (_i, ctx) => {
        const now = clock();
        const [{ sessions }, leads, b] = await Promise.all([
          people.trialSessions({ authData: a }),
          people.leadBoard({}, { authData: a }).catch(() => null),
          board(now).catch(() => null),
        ]);
        const zone = b?.timeZone ?? "UTC";
        const f = trialsTodayFacts(
          sessions,
          leads ? leads.leads : null,
          localDay(now.toISOString(), zone),
          zone,
          (r) => ctx.handles.add(r),
        );
        return {
          model: f.model,
          raw: f.raw,
          records: f.model.today.length + f.model.upcomingWithSeats.length,
        };
      },
    },
    {
      kind: "read",
      name: "checkin_list",
      description:
        "Today's check-in board as counts: for each session its time, phase, how many athletes are expected, already here and not coming, with totals. Never names a child; check-ins themselves happen at the station.",
      audiences: ["frontdesk"],
      input: NoInput,
      run: async (_i, ctx) => {
        const s = await frontdesk.stationBoard({ authData: a });
        const f = checkinFacts(s, (r) => ctx.handles.add(r));
        return { model: f.model, raw: f.raw, records: f.model.sessions.length };
      },
    },
    {
      kind: "write",
      name: "book_trial",
      description:
        "Book a lead (handle from trials_today or register_lead) into a trial session with a seat left (handle from trials_today). The person approves it on a card first; nothing is booked unless they approve. Rebooking moves the lead's earlier trial.",
      audiences: ["frontdesk"],
      input: TrialInput,
      preview: async (i, ctx) => {
        const input = TrialInput.parse(i);
        const lead = record(ctx, input.lead, "lead");
        const session = record(ctx, input.session, "session");
        const refused = trialRefusal(lead, session);
        if (refused) throw new Error(refused);
        return {
          preview: {
            title: `Book a trial for ${lead.label}'s family?`,
            lines: [
              `${session.label}${session.sub ? ` · ${session.sub}` : ""}`,
              ...(session.at ? [`Starts ${session.at}`] : []),
            ],
            amount: null,
          },
          subject: trialSubject(lead.id, session.id),
        };
      },
      run: async (confirmed, subject) => {
        const token = assertConfirmed(confirmed, "book_trial", subject);
        const channel = confirmed.binding.channel;
        const key = writeKey(token, channel);
        const leadId = String(subject.leadId);
        const sessionId = String(subject.sessionId);
        const l = await people.bookTrial(
          { idempotencyKey: key, id: leadId, sessionId },
          { authData: a },
        );
        await auditToolWrite(a, {
          tool: "book_trial",
          channel,
          key,
          target: { type: "lead", id: leadId },
          counts: { trials: 1 },
        });
        return { model: { booked: true, stage: l.stage }, records: 1 };
      },
    },
    {
      kind: "write",
      name: "register_lead",
      description:
        "Register a new lead from what the person told you: the contact's first and last name, an email or a phone number, optionally the child's first name (never a date of birth), and where they came from (walk_in, phone, event, social, website). The person approves exactly what is saved on a card first. No marketing consent is recorded: the family gives it in the app.",
      audiences: ["frontdesk"],
      input: LeadInput,
      preview: async (i) => {
        const out = leadDraft(LeadInput.parse(i));
        if ("refused" in out) throw new Error(out.refused);
        return {
          preview: {
            title: `Register ${out.draft.contact.firstName} ${out.draft.contact.lastName} as a new lead?`,
            lines: leadPreviewLines(out.draft),
            amount: null,
          },
          subject: leadSubject(out.draft),
        };
      },
      run: async (confirmed, subject, ctx) => {
        const token = assertConfirmed(confirmed, "register_lead", subject);
        const draft = draftFromSubject(subject);
        if (!draft) throw new Error("The approved lead could not be read: ask again.");
        const channel = confirmed.binding.channel;
        const key = writeKey(token, channel);
        const l = await people.createLead(
          {
            idempotencyKey: key,
            source: draft.source,
            contact: draft.contact,
            child: draft.child,
            // The AI never records a consent (safety lines): the family gives it in the app.
            marketingConsent: false,
          },
          { authData: a },
        );
        await auditToolWrite(a, {
          tool: "register_lead",
          channel,
          key,
          target: { type: "lead", id: l.id },
          counts: { leads: 1 },
        });
        return {
          model: {
            registered: true,
            lead: leadHandle(
              {
                id: l.id,
                stage: l.stage,
                source: l.source,
                contact: { firstName: l.contact.firstName },
                followUp: l.followUp,
                createdAt: l.createdAt,
                trial: null,
              },
              (r) => ctx.handles.add(r),
            ),
          },
          records: 1,
        };
      },
    },
  ];
}
