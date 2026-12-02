import type { ShowcaseAthleteFacts } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { people, safety } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";

/*
 * What Showcase knows of the academy's athletes at one check, read live every time (never kept
 * here): people's facts (status, every-guardian photo consent, node, names for the name check)
 * and the Consent Centre's latest explicit photo, video and marketing answers. Names stay in
 * memory for the check only; nothing here is stored, logged or sent back.
 *
 * A failed read answers `ok: false`: every athlete is then unknown, so every check that needs
 * them refuses (fail closed). The take-down sweep skips a run on `ok: false` instead (a take-down
 * is final, so it never acts on an answer it didn't get). People answers at most
 * `PEOPLE_ATHLETE_FACTS_CAP` athletes: a list that reaches it is `capped`, and an athlete missing
 * from it is unknown (still refused by every check, never taken down as archived).
 */

/** people.athleteFacts answers at most this many athletes (services/academorix/people/src/modules/athletes/actions/internal.action.ts). */
export const PEOPLE_ATHLETE_FACTS_CAP = 5000;

export interface Roster {
  ok: boolean;
  /** The list stopped at people's cap: someone missing from it is not known to be gone. */
  capped: boolean;
  facts: Map<string, ShowcaseAthleteFacts>;
  /** athlete id → the node the athlete belongs to (a goal photo's audience). */
  nodes: Map<string, string>;
  people: { id: string; firstName: string; lastName: string }[];
}

const KINDS = new Set(["photo", "video", "marketing"]);

export async function readRoster(as?: { authData: AuthData }): Promise<Roster> {
  try {
    const [{ athletes }, { decisions }] = await Promise.all([
      people.athleteFacts(as),
      safety.mediaConsents(as),
    ]);
    const latest = new Map<string, { granted: boolean; at: string }>();
    for (const d of decisions) {
      if (!KINDS.has(d.kind)) continue;
      const key = `${d.athleteId}\u0000${d.kind}`;
      const cur = latest.get(key);
      if (!cur || cur.at < d.at) latest.set(key, { granted: d.granted, at: d.at });
    }
    const cc = (id: string, kind: string): boolean | null =>
      latest.get(`${id}\u0000${kind}`)?.granted ?? null;
    const facts = new Map<string, ShowcaseAthleteFacts>();
    const nodes = new Map<string, string>();
    for (const x of athletes) {
      facts.set(x.athleteId, {
        status: x.status,
        photoConsent: x.photoConsent,
        ccPhoto: cc(x.athleteId, "photo"),
        ccVideo: cc(x.athleteId, "video"),
        ccMarketing: cc(x.athleteId, "marketing"),
      });
      nodes.set(x.athleteId, x.scopePath);
    }
    return {
      ok: true,
      capped: athletes.length >= PEOPLE_ATHLETE_FACTS_CAP,
      facts,
      nodes,
      people: athletes.map((x) => ({
        id: x.athleteId,
        firstName: x.firstName,
        lastName: x.lastName,
      })),
    };
  } catch (e) {
    warn("showcase: the roster could not be read; every athlete counts as unknown", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return { ok: false, capped: false, facts: new Map(), nodes: new Map(), people: [] };
  }
}
