import type {
  AthleteStatus,
  CommunicationPrefs,
  ConsentKind,
  Id,
  Money,
  Relationship,
} from "@academorix/domain";

import type { Page } from "./client";

/*
 * Households — the console's Families page in one read. Two children share a household when
 * they share a guardian (connected components over guardian ↔ athlete links); an athlete with
 * no guardian (an adult) is a household of one. The id is the lowest guardian user id in the
 * component (the athlete id for a household of one) — stable across reloads and shareable.
 *
 * Visibility follows the athlete list: staff see households with at least one child under
 * their scope, a coach sees households with a child on a team they coach — and then only the
 * children they may see.
 */

export interface AdminHouseholdGuardian {
  userId: Id<"user">;
  name: string;
  email: string;
  phone: string | null;
  /** Relationship to each child of the household. */
  relationships: readonly { athleteId: Id<"athlete">; relationship: Relationship }[];
  isPrimary: boolean;
  isPayer: boolean;
  /** The guardian's contact preference (their first link's, in guardian order). */
  communication: CommunicationPrefs;
}

export interface AdminHouseholdChild {
  athleteId: Id<"athlete">;
  name: string;
  firstName: string;
  age: number;
  /** Active team names, comma separated ("U12 Falcons, Swim Squad"). */
  teams: string;
  status: AthleteStatus;
  /** What is still owed on the child's payable invoices; null when nothing. */
  balance: Money | null;
  /** Effective consents (every guardian's latest decision, as on the athlete page). */
  consents: Readonly<Record<ConsentKind, boolean>>;
}

export type HouseholdConsentStatus = "complete" | "partial" | "none";

export interface AdminHouseholdRow {
  id: string;
  /** "Al Mansoori household" — the primary guardian's surname. */
  name: string;
  /** Primary first, then by name. */
  guardians: readonly AdminHouseholdGuardian[];
  /** Oldest first. */
  children: readonly AdminHouseholdChild[];
  payerUserIds: readonly Id<"user">[];
  /** Sum of the children's balances (one currency per academy); null when nothing is owed. */
  balance: Money | null;
  /** Branches the children train at (names, and their scope ids for filters). */
  branches: readonly string[];
  branchScopeIds: readonly Id<"scope">[];
  /** The primary guardian's contact preference. */
  contactPreference: CommunicationPrefs | null;
  /** Consents across the children (photo / medical / transport each). */
  consents: { status: HouseholdConsentStatus; granted: number; total: number };
}

export interface AdminHouseholdQuery {
  /** Guardian name / email / phone or child name. */
  q?: string;
  branchScopeId?: Id<"scope">;
  /** Only households that owe something. */
  owing?: boolean;
  /** Only households whose consents are not complete. */
  missingConsents?: boolean;
  /** Opaque cursor from the previous page. */
  cursor?: string;
  /** 1–100, default 50. */
  limit?: number;
}

export interface HouseholdsApi {
  /** Families (console). Reads: athlete-list visibility (staff scope, a coach's teams). */
  adminHouseholds(query?: AdminHouseholdQuery): Promise<Page<AdminHouseholdRow>>;
}

// --- the grouping rule (shared by the fixture adapter and the people service) ---------------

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
  consents: Readonly<Record<ConsentKind, boolean>>;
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
        consents: k.consents,
      }))
      .sort((a, b) => b.age - a.age || a.name.localeCompare(b.name));
    const owed = children.map((c) => c.balance).filter((m): m is Money => m !== null);
    let granted = 0;
    for (const c of children) for (const k of CONSENTS) if (c.consents[k]) granted += 1;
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
