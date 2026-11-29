import type {
  AdminHouseholdChild,
  AdminHouseholdGuardian,
  AdminHouseholdQuery,
  AdminHouseholdRow,
  HouseholdConsentStanding,
  Page,
} from "@academorix/api";
import type {
  AthleteStatus,
  CommunicationPrefs,
  ConsentKind,
  Id,
  Money,
  Relationship,
} from "@academorix/domain";

/*
 * The household grouping rule behind `GET /people/households` (households.ts): two children
 * share a household when they share a guardian (connected components over guardian ↔ athlete
 * links); an athlete with no guardian (an adult) is a household of one. The id is the lowest
 * guardian user id in the component (the athlete id for a household of one).
 */

/** One visible athlete with what the household row needs. */
export interface HouseholdMember {
  athleteId: Id<"athlete">;
  firstName: string;
  lastName: string;
  age: number;
  teams: readonly string[];
  status: AthleteStatus;
  branches: readonly { scopeId: Id<"scope">; name: string }[];
  balance: Money | null;
  /** Who stands behind each consent in force (ACA-2584; `householdStanding`). */
  consents: Readonly<Record<ConsentKind, HouseholdConsentStanding>>;
  /** In guardian order (primary first). */
  guardians: readonly {
    userId: Id<"user">;
    name: string;
    email: string;
    phone: string | null;
    relationship: Relationship;
    isPrimary: boolean;
    isPayer: boolean;
    communication: CommunicationPrefs;
  }[];
}

const CONSENTS: readonly ConsentKind[] = ["photo", "medical", "transport"];

/**
 * How one consent counts in the household view (pure; ACA-2584, as the safety coverage report
 * counts it): only a yes the guardian gave themself is `given`; a paper form on file is `paper`, a
 * migrated staff-recorded yes `paper_legacy`; a yes with no basis is read as legacy paper (fail
 * closed: never as the guardian's); anything else is `not_given`.
 */
export function householdStanding(
  s:
    | { granted: boolean; basis?: "person" | "paper" | "paper_legacy"; unattributed?: boolean }
    | undefined,
): HouseholdConsentStanding {
  if (!s?.granted) return "not_given";
  if (s.basis === "person") return "given";
  if (s.basis === "paper") return "paper";
  // R4: a tick nobody's name was recorded with is shown as "not confirmed" and never counted.
  return s.basis === "paper_legacy" && s.unattributed === true ? "unconfirmed" : "paper_legacy";
}

const standingMap = (
  c: Readonly<Record<ConsentKind, HouseholdConsentStanding>>,
): Record<ConsentKind, HouseholdConsentStanding> => ({
  photo: c.photo,
  medical: c.medical,
  transport: c.transport,
});

/** Group athletes into households (connected components over shared guardians), sorted by name. */
export function buildHouseholds(members: readonly HouseholdMember[]): AdminHouseholdRow[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let p = parent.get(x) ?? x;
    if (p !== x) {
      p = find(p);
      parent.set(x, p);
    }
    return p;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  for (const m of members) {
    const ids = m.guardians.map((g) => g.userId as string);
    for (const id of ids) if (!parent.has(id)) parent.set(id, id);
    for (let i = 1; i < ids.length; i++) union(ids[0]!, ids[i]!);
  }

  const byRoot = new Map<string, HouseholdMember[]>();
  for (const m of members) {
    const first = m.guardians[0]?.userId as string | undefined;
    const root = first ? find(first) : `ath:${m.athleteId}`;
    byRoot.set(root, [...(byRoot.get(root) ?? []), m]);
  }

  const out: AdminHouseholdRow[] = [];
  for (const [root, kids] of byRoot) {
    const guardians = new Map<string, AdminHouseholdGuardian>();
    for (const k of kids)
      for (const g of k.guardians) {
        const prev = guardians.get(g.userId);
        guardians.set(g.userId, {
          userId: g.userId,
          name: g.name,
          email: g.email,
          phone: g.phone,
          relationships: [
            ...(prev?.relationships ?? []),
            { athleteId: k.athleteId, relationship: g.relationship },
          ],
          isPrimary: (prev?.isPrimary ?? false) || g.isPrimary,
          isPayer: (prev?.isPayer ?? false) || g.isPayer,
          communication: prev?.communication ?? g.communication,
        });
      }
    const gl = [...guardians.values()].sort(
      (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.name.localeCompare(b.name),
    );
    const children: AdminHouseholdChild[] = kids
      .map((k) => ({
        athleteId: k.athleteId,
        name: `${k.firstName} ${k.lastName}`,
        firstName: k.firstName,
        age: k.age,
        teams: k.teams.join(", "),
        status: k.status,
        balance: k.balance && k.balance.amountMinor > 0 ? k.balance : null,
        consents: {
          photo: k.consents.photo === "given",
          medical: k.consents.medical === "given",
          transport: k.consents.transport === "given",
        },
        consentStanding: standingMap(k.consents),
      }))
      .sort((a, b) => b.age - a.age || a.name.localeCompare(b.name));
    const owed = children.map((c) => c.balance).filter((m): m is Money => m !== null);
    // ACA-2584: the guardian's own yes only; paper and legacy paper are counted apart, never added.
    let granted = 0;
    let paper = 0;
    let paperLegacy = 0;
    for (const c of children)
      for (const k of CONSENTS) {
        const st = c.consentStanding[k];
        if (st === "given") granted += 1;
        else if (st === "paper") paper += 1;
        else if (st === "paper_legacy") paperLegacy += 1;
      }
    const total = children.length * CONSENTS.length;
    const surname = (gl[0]?.name ?? children[0]?.name ?? "").split(" ").slice(1).join(" ");
    out.push({
      id: root.startsWith("ath:") ? root.slice(4) : root,
      name: surname ? `${surname} household` : "Household",
      guardians: gl,
      children,
      payerUserIds: gl.filter((g) => g.isPayer).map((g) => g.userId),
      balance: owed.length
        ? {
            amountMinor: owed.reduce((n, m) => n + m.amountMinor, 0),
            currency: owed[0]!.currency,
          }
        : null,
      branches: [...new Set(kids.flatMap((k) => k.branches.map((b) => b.name)))].sort(),
      branchScopeIds: [...new Set(kids.flatMap((k) => k.branches.map((b) => b.scopeId)))].sort(),
      contactPreference: gl[0]?.communication ?? null,
      consents: {
        status: granted === total ? "complete" : granted === 0 ? "none" : "partial",
        granted,
        paper,
        paperLegacy,
        total,
      },
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** The query's filters and page over built households (cursor = the last household id). */
export function pageHouseholds(
  rows: readonly AdminHouseholdRow[],
  query: AdminHouseholdQuery | undefined,
): Page<AdminHouseholdRow> {
  const limit = query?.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("limit is 1–100");
  const needle = query?.q?.trim().toLowerCase();
  const filtered = rows.filter((h) => {
    if (query?.owing && !h.balance) return false;
    if (query?.missingConsents && h.consents.status === "complete") return false;
    if (query?.branchScopeId && !h.branchScopeIds.includes(query.branchScopeId)) return false;
    if (!needle) return true;
    return [
      ...h.guardians.flatMap((g) => [g.name, g.email, g.phone ?? ""]),
      ...h.children.map((c) => c.name),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
  let start = 0;
  if (query?.cursor) {
    const i = filtered.findIndex((h) => h.id === query.cursor);
    if (i < 0) throw new RangeError("that page is out of date — reload the list");
    start = i + 1;
  }
  const items = filtered.slice(start, start + limit);
  const more = start + limit < filtered.length;
  return { items, nextCursor: more ? items.at(-1)!.id : null, total: filtered.length };
}
