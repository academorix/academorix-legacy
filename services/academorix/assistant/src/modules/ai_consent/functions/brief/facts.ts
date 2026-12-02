import { APIError } from "encore.dev/api";
import { attendance, commerce, people, safety, scheduling, workforce } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { aiAllowedAthletes } from "../ai-consent.function";
import {
  BRIEF_COUNT_MAX,
  briefChildren,
  briefFacts,
  daySessionsOf,
  invoiceCountsOf,
  localDayBounds,
  type BriefFacts,
  type BriefSection,
} from "./rules";

/*
 * The morning brief's facts (ACA-2736), read AS THE PERSON through the owning services' own
 * endpoints (`identity.memberAuthData`: read-only, never written with), so each service's checks
 * decide what the person's role really covers. A section the person can't read (permission
 * denied, module off, not found) is simply left out; any other failure fails the run.
 *
 * Every reader copies counts, local times and consented first names only (`briefFacts` rebuilds
 * the result from an allow-list). Never a surname, a payer, an amount, a note, a team, a venue, a
 * leave kind, a credential kind or a record id. Children: only those with a current AI yes
 * (`aiAllowedAthletes`, read on every run) are named; the rest are counted.
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** A refusal that means "not for this person / not here": the section is left out. */
const notCovered = (e: unknown) =>
  e instanceof APIError &&
  (e.code === "permission_denied" || e.code === "not_found" || e.code === "failed_precondition");

async function covered<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    if (notCovered(e)) return null;
    throw e;
  }
}

/** The facts, and the athletes they name (the channel gate's children rule reads them). */
export interface BriefRead {
  facts: BriefFacts;
  /** The ids of the children named by first name in `facts`; never sent anywhere. */
  namedAthleteIds: string[];
}

/** One person's brief facts for local day `date` in `tz`, for the sections their role covers. */
export async function readBriefFacts(
  a: Caller,
  sections: readonly BriefSection[],
  date: string,
  tz: string,
): Promise<BriefRead> {
  const opts = { authData: a };
  const { from, to } = localDayBounds(date, tz);
  const want = new Set(sections);
  const raw: BriefFacts = { date };
  const namedAthleteIds: string[] = [];

  if (want.has("unpaid_invoices")) {
    const r = await covered(() => commerce.adminInvoices({}, opts));
    if (r) raw.unpaidInvoices = invoiceCountsOf(r.invoices, date);
  }

  if (want.has("sessions_today") || want.has("trials_today")) {
    const r = await covered(() =>
      scheduling.events({ from: from.toISOString(), to: to.toISOString(), view: "coach" }, opts),
    );
    if (r) {
      if (want.has("sessions_today")) raw.sessionsToday = daySessionsOf(r.items, tz);
      if (want.has("trials_today"))
        raw.trialsToday = {
          sessions: daySessionsOf(
            r.items.filter((s) => s.event.kind === "trial"),
            tz,
          ).count,
        };
    }
  }

  if (want.has("absences_today")) {
    // Approved leave covering today, everyone the person may see (workforce.view): a count only,
    // never who or why (a sick-leave kind is never read into a brief).
    const r = await covered(() =>
      workforce.listLeave(
        { state: "approved", from: date, to: date, limit: BRIEF_COUNT_MAX },
        opts,
      ),
    );
    if (r) raw.absencesToday = { staffAway: r.items.length };
  }

  if (want.has("expiring_credentials")) {
    // Staff credentials (console staff only): the board's own count, never a row.
    const r = await covered(() => safety.credentialBoard(opts));
    if (r) raw.expiringCredentials = { staff: r.counts.expiring };
  }

  if (want.has("registers_to_take")) {
    const r = await covered(() => attendance.myRegistersToday(opts));
    if (r)
      raw.registersToTake = { count: r.registers.filter((x) => x.state !== "confirmed").length };
  }

  if (want.has("children_today")) {
    const fam = await covered(() => people.family(opts));
    if (fam) {
      const kids = fam.children.map((c) => ({ id: c.athlete.id, firstName: c.athlete.firstName }));
      // C9 on every run: a withdrawal applies to the very next brief.
      const allowed = await aiAllowedAthletes(
        kids.map((k) => k.id),
        a,
      );
      const split = briefChildren(kids, allowed);
      const children: NonNullable<BriefFacts["children"]> = [];
      for (const { child, firstName } of split.named) {
        namedAthleteIds.push(child.id);
        const ev = await covered(() =>
          scheduling.events(
            { from: from.toISOString(), to: to.toISOString(), view: "family", athleteId: child.id },
            opts,
          ),
        );
        const d = daySessionsOf(ev?.items ?? [], tz);
        children.push({ firstName, sessionsToday: d.count, firstAt: d.firstAt });
      }
      raw.children = children;
      if (split.withheld) raw.childrenWithoutAiConsent = split.withheld;
    }
  }

  if (want.has("family_invoices")) {
    const r = await covered(() => commerce.myInvoices(opts));
    if (r) raw.familyInvoices = invoiceCountsOf(r.invoices, date);
  }

  if (want.has("my_sessions_today")) {
    const r = await covered(() =>
      scheduling.events({ from: from.toISOString(), to: to.toISOString(), view: "athlete" }, opts),
    );
    if (r) raw.mySessionsToday = daySessionsOf(r.items, tz);
  }

  return { facts: briefFacts(raw), namedAthleteIds };
}
