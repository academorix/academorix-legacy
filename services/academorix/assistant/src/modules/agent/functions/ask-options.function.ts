import { ASK_MAX_OPTIONS, type AskRecordKind } from "@academorix/domain";
import { people, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { aiAllowedAthletes, splitByConsent } from "../../ai_consent/functions/ai-consent.function";
import {
  coachDayContext,
  familyWeekContext,
  type RowRef,
} from "../../assistant/functions/context.function";
import type { Handles } from "../../chat/functions/handles.function";
import type { AgentProfile } from "../../chat/functions/profile.function";
import type { AskOptionWire } from "../../chat/functions/types.function";

/*
 * The records an `ask_user` question offers (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.4),
 * listed by the SERVER as the caller — never written by the model — and listed again when the
 * person answers, so a pick that left their reach (or lost its AI consent) is refused. Children
 * and athletes only with AI consent (C9). At most 6 options; the option id is the record's handle.
 */

type Caller = AuthData & { tenantID: string; userID: string };

const take = (rows: readonly RowRef[], handles: Handles): AskOptionWire[] => {
  const seen = new Set<string>();
  const out: AskOptionWire[] = [];
  for (const r of rows) {
    if (seen.has(`${r.kind}:${r.id}`)) continue;
    seen.add(`${r.kind}:${r.id}`);
    out.push({ id: handles.add(r), label: r.sub ? `${r.label} · ${r.sub}` : r.label });
    if (out.length >= ASK_MAX_OPTIONS) break;
  }
  return out;
};

async function consentedChildren(a: Caller): Promise<RowRef[]> {
  const fam = await people.family({ authData: a });
  const allowed = await aiAllowedAthletes(
    fam.children.map((c) => c.athlete.id),
    a,
  );
  return splitByConsent(fam.children, (c) => c.athlete.id, allowed).kept.map((c) => ({
    kind: "athlete",
    id: c.athlete.id,
    label: c.athlete.firstName,
  }));
}

export function askOptionsFor(a: Caller, p: AgentProfile) {
  return async (kind: AskRecordKind, handles: Handles): Promise<AskOptionWire[]> => {
    switch (kind) {
      case "child":
        return p.family ? take(await consentedChildren(a), handles) : [];
      case "athlete": {
        if (p.family && !p.staff) return take(await consentedChildren(a), handles);
        // Staff: athletes this question already read (a register, a summary), still consented.
        const known = handles
          .entries()
          .map(([, r]) => r)
          .filter((r) => r.kind === "athlete");
        const allowed = await aiAllowedAthletes(
          known.map((r) => r.id),
          a,
        );
        return take(
          known.filter((r) => allowed.has(r.id)).map((r) => ({ ...r, kind: "athlete" as const })),
          handles,
        );
      }
      case "session": {
        if (p.staff) {
          const c = await coachDayContext(new Date(), a);
          return take([...(c.rows?.today ?? []), ...(c.rows?.nextSevenDays ?? [])], handles);
        }
        if (!p.family) return [];
        const c = await familyWeekContext(new Date(), a);
        const rows = Object.entries(c.rows ?? {})
          .filter(([k]) => k.endsWith(".comingSessions"))
          .flatMap(([, v]) => v)
          .sort((x, y) => String(x.at ?? "").localeCompare(String(y.at ?? "")));
        return take(rows, handles);
      }
      case "team": {
        if (!p.staff) return [];
        const { teams } = await tenancy.myTeams({ authData: a });
        return take(
          teams.map((t) => ({
            kind: "team" as const,
            id: t.team.id,
            label: t.team.name,
            sub: t.team.ageGroup,
          })),
          handles,
        );
      }
    }
  };
}
