import type { AdminAthleteDetail, AdminAthleteRow } from "@academorix/api";
import type { CommunicationChannel, ConsentKind, Money, Relationship } from "@academorix/domain";
import { CONSENT_KINDS } from "@academorix/domain";

/*
 * Households, derived from the M2 athlete read model: every athlete row carries its
 * guardians (user id, relationship, primary, payer), so two children share a household when
 * they share a guardian (connected components over guardian ↔ athlete links). The id is the
 * lowest guardian user id in the component — stable across reloads and shareable in a URL.
 *
 * Contact preference and consents need the athlete detail (GuardianView.communication and
 * the effective ConsentSummary); the page loads those per visible household. An
 * `adminHouseholds` read on the API would replace this derivation (see TASKS.md).
 */

export interface HouseholdGuardianRow {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  /** Relationship to each child. */
  relationships: readonly { athleteId: string; relationship: Relationship }[];
  isPrimary: boolean;
  isPayer: boolean;
}

export interface HouseholdChild {
  athleteId: string;
  name: string;
  firstName: string;
  age: number;
  teams: string;
  status: string;
  balance: Money | null;
}

export interface Household {
  id: string;
  /** "Al Mansoori household" — the primary guardian's surname. */
  name: string;
  guardians: readonly HouseholdGuardianRow[];
  children: readonly HouseholdChild[];
  payers: readonly HouseholdGuardianRow[];
  /** Sum of the children's open balances (one currency per academy). */
  balance: Money | null;
  branches: readonly string[];
  searchText: string;
}

export function deriveHouseholds(rows: readonly AdminAthleteRow[]): Household[] {
  // Union-find over guardian user ids; each athlete joins its guardians.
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
  for (const r of rows) {
    const ids = r.guardians.map((g) => g.userId as string);
    for (const id of ids) if (!parent.has(id)) parent.set(id, id);
    for (let i = 1; i < ids.length; i++) union(ids[0]!, ids[i]!);
  }

  const byRoot = new Map<string, AdminAthleteRow[]>();
  for (const r of rows) {
    const first = r.guardians[0]?.userId as string | undefined;
    // An athlete with no guardian (an adult) is a household of one.
    const root = first ? find(first) : `ath:${r.athlete.id}`;
    const list = byRoot.get(root) ?? [];
    list.push(r);
    byRoot.set(root, list);
  }

  const households: Household[] = [];
  for (const [root, members] of byRoot) {
    const guardians = new Map<string, HouseholdGuardianRow>();
    for (const r of members)
      for (const g of r.guardians) {
        const prev = guardians.get(g.userId);
        const rel = { athleteId: r.athlete.id as string, relationship: g.relationship };
        guardians.set(g.userId, {
          userId: g.userId,
          name: g.name,
          email: g.email,
          phone: g.phone,
          relationships: [...(prev?.relationships ?? []), rel],
          isPrimary: (prev?.isPrimary ?? false) || g.isPrimary,
          isPayer: (prev?.isPayer ?? false) || g.isPayer,
        });
      }
    const gl = [...guardians.values()].sort(
      (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.name.localeCompare(b.name),
    );
    const children: HouseholdChild[] = members
      .map((r) => ({
        athleteId: r.athlete.id as string,
        name: `${r.athlete.firstName} ${r.athlete.lastName}`,
        firstName: r.athlete.firstName,
        age: r.age,
        teams: r.teams.map((t) => t.name).join(", "),
        status: r.athlete.status,
        balance: r.balance,
      }))
      .sort((a, b) => b.age - a.age);
    const owed = members.map((r) => r.balance).filter((m): m is Money => Boolean(m));
    const balance = owed.length
      ? { amountMinor: owed.reduce((n, m) => n + m.amountMinor, 0), currency: owed[0]!.currency }
      : null;
    const surname = (gl[0]?.name ?? children[0]?.name ?? "").split(" ").slice(1).join(" ");
    const branches = [...new Set(members.flatMap((r) => r.branches.map((b) => b.name)))];
    households.push({
      id: root.startsWith("ath:") ? root.slice(4) : root,
      name: surname ? `${surname} household` : "Household",
      guardians: gl,
      children,
      payers: gl.filter((g) => g.isPayer),
      balance,
      branches,
      searchText: [
        ...gl.flatMap((g) => [g.name, g.email, g.phone ?? ""]),
        ...children.map((c) => c.name),
      ]
        .join(" ")
        .toLowerCase(),
    });
  }
  return households.sort((a, b) => a.name.localeCompare(b.name));
}

export type ConsentStatus = "complete" | "partial" | "none" | "unknown";

/** The household's consents across its children (photo / medical / transport). */
export function consentStatus(details: readonly (AdminAthleteDetail | undefined)[]): {
  status: ConsentStatus;
  granted: number;
  total: number;
} {
  if (details.length === 0 || details.some((d) => !d))
    return { status: "unknown", granted: 0, total: 0 };
  let granted = 0;
  let total = 0;
  for (const d of details)
    for (const k of CONSENT_KINDS as readonly ConsentKind[]) {
      total += 1;
      if (d!.consents[k]?.granted) granted += 1;
    }
  return {
    status: granted === total ? "complete" : granted === 0 ? "none" : "partial",
    granted,
    total,
  };
}

export const CHANNEL_LABEL: Record<CommunicationChannel, string> = {
  push: "App",
  email: "Email",
  sms: "SMS",
  whatsapp: "WhatsApp",
};

/** The primary guardian's first channel ("Email · English"). */
export function contactPreference(
  details: readonly (AdminAthleteDetail | undefined)[],
  userId: string | undefined,
): string | null {
  for (const d of details) {
    const g = d?.guardians.find((x) => x.userId === userId) ?? d?.guardians[0];
    if (g) {
      const ch = g.communication.channels[0];
      return `${ch ? CHANNEL_LABEL[ch] : "—"} · ${g.communication.language === "ar" ? "Arabic" : "English"}`;
    }
  }
  return null;
}
