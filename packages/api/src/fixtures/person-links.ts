/**
 * The fixture adapter's Academorix ID module — cross-academy person linking.
 *
 * STAND-IN FOR A PLATFORM SERVICE. In production the registry (`GlobalPerson`)
 * lives in its own service and database, outside every tenant, behind a
 * data-residency decision that hasn't been made. Here it is an in-memory array
 * seeded from Elite's athletes plus two people at academies the fixture doesn't
 * model (Dubai Hawks FC, Gulf Swim Club).
 *
 * The rules are `@academorix/domain`'s: lookup answers `{ found }` only, rate
 * limited per caller and logged; a link shares nothing until the family approves
 * a subset of the requested fields; medical / safeguarding never; either side can
 * end it; every lookup, decision, end and shared read is audited.
 */
import {
  createLinkRequest,
  decideLink,
  effectiveLinkStatus,
  endLink,
  formatAcademorixId,
  linkDeciders,
  LOOKUP_LIMIT,
  lookupCallerKey,
  lookupPerson,
  normalizeAcademorixId,
  queriedHint,
  rateLimitState,
  readShared,
  type GlobalPerson,
  type Id,
  type LookupLogEntry,
  type PersonLink,
  type Role,
  type ShareableProfile,
  type ShareField,
  type Tenant,
  type User,
} from "@academorix/domain";
import { roleCan } from "@academorix/iam";

import { ApiError } from "../errors";
import type { FamilyLinkRequest, PersonLinksApi, PersonLinkView } from "../person-links";
import { auditSnapshot, type RecordAudit } from "./audit";
import type { World } from "./world";

export interface PersonLinksModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit: RecordAudit;
  /** The session's tenant and the caller's console role in it. */
  active: (u: User) => { tenant: Tenant; consoleRole: Role | null };
  userName: (id: string) => string;
}

type Methods = Pick<PersonLinksApi, keyof PersonLinksApi>;

const DAY = 86_400_000;
const GENERIC_MISS = "No match for that Academorix ID and date of birth";

export function personLinksModule(ctx: PersonLinksModuleContext) {
  const { world, now, currentUser, run, idempotent, recordAudit } = ctx;
  const eliteId = world.tenant.id;

  // --- registry + home records -------------------------------------------------------------------
  const registry: GlobalPerson[] = [];
  /** Profiles of people homed at academies the fixture doesn't model. */
  const externalProfiles = new Map<string, ShareableProfile>();
  const externalAcademies = new Map<string, string>([
    ["ten_hawks", "Dubai Hawks FC"],
    ["ten_gulf", "Gulf Swim Club"],
  ]);
  const tenantName = (id: string) =>
    world.tenancy.tenants.find((t) => t.id === id)?.name ??
    externalAcademies.get(id) ??
    "Another academy";

  const IDS: Record<string, string> = {
    ath_adam: "per_01JADAM0K2P7",
    ath_layla: "per_01JLAYLA4B2C",
    ath_yousef: "per_01JYOUSEF5D8",
  };
  for (const a of world.athletes) {
    const id = (a.personId ?? IDS[a.id]) as Id<"person"> | undefined;
    if (!id) continue;
    a.personId = id; // the tenant record points at the person — never the other way round with PII
    registry.push({
      id,
      dateOfBirth: a.dateOfBirth,
      homeTenantId: eliteId,
      homeAthleteId: a.id,
      createdAt: new Date(world.now.getTime() - 400 * DAY).toISOString(),
    });
  }
  const year = world.now.getUTCFullYear();
  const external = (id: string, tenantId: string, athleteId: string, p: ShareableProfile) => {
    registry.push({
      id: id as Id<"person">,
      dateOfBirth: p.dateOfBirth,
      homeTenantId: tenantId as Id<"tenant">,
      homeAthleteId: athleteId as Id<"athlete">,
      createdAt: new Date(world.now.getTime() - 300 * DAY).toISOString(),
    });
    externalProfiles.set(id, p);
  };
  external("per_01JRAMI9HAWK", "ten_hawks", "ath_hawks_rami", {
    firstName: "Rami",
    lastName: "Khoury",
    dateOfBirth: `${year - 12}-03-17`,
    photoUrl: null,
    sportHistory: [
      {
        sportKey: "football",
        academyName: "Dubai Hawks FC",
        team: "U12 Blue",
        from: `${year - 3}-09-01`,
        to: null,
      },
    ],
    certificates: [
      { title: "Player of the season", issuedOn: `${year - 1}-06-10`, issuer: "Dubai Hawks FC" },
    ],
  });
  external("per_01JMIAGULF22", "ten_gulf", "ath_gulf_mia", {
    firstName: "Mia",
    lastName: "Santos",
    dateOfBirth: `${year - 10}-08-02`,
    photoUrl: null,
    sportHistory: [
      {
        sportKey: "swimming",
        academyName: "Gulf Swim Club",
        team: "Squad B",
        from: `${year - 2}-01-10`,
        to: null,
      },
    ],
    certificates: [],
  });

  const personOr = (id: string) => registry.find((p) => p.id === id);
  const eliteAthlete = (id: string) => world.athletes.find((a) => a.id === id);

  /** The shareable view of a home record — built field by field, nothing medical exists on it. */
  const sourceOf = (p: GlobalPerson): ShareableProfile | null => {
    if (p.homeTenantId !== eliteId) return externalProfiles.get(p.id) ?? null;
    const a = eliteAthlete(p.homeAthleteId);
    if (!a) return null;
    return {
      firstName: a.firstName,
      lastName: a.lastName,
      dateOfBirth: a.dateOfBirth,
      photoUrl: a.photoUrl,
      sportHistory: world.enrollments
        .filter((e) => e.athleteId === a.id)
        .map((e) => ({
          sportKey: e.sportKey,
          academyName: world.tenant.name,
          team: world.teams.find((t) => t.id === e.teamId)?.name ?? null,
          from: e.startedOn,
          to: e.endedOn,
        })),
      certificates:
        a.id === "ath_zain"
          ? [{ title: "Level 3 swimmer", issuedOn: `${year - 1}-06-01`, issuer: world.tenant.name }]
          : [],
    };
  };

  const decidersOf = (p: GlobalPerson) => {
    if (p.homeTenantId !== eliteId)
      return { who: "guardians" as const, userIds: [] as Id<"user">[] };
    const a = eliteAthlete(p.homeAthleteId);
    const athleteUserId =
      ([...world.athleteLogins].find(([, athleteId]) => athleteId === p.homeAthleteId)?.[0] as
        | Id<"user">
        | undefined) ?? null;
    return linkDeciders(
      {
        dateOfBirth: a?.dateOfBirth ?? p.dateOfBirth,
        athleteUserId,
        guardianUserIds: world.guardians
          .filter((g) => g.athleteId === p.homeAthleteId)
          .map((g) => g.userId),
      },
      now().toISOString().slice(0, 10),
    );
  };

  // --- links + the lookup log --------------------------------------------------------------------
  const links: PersonLink[] = [];
  const lookupLog: LookupLogEntry[] = [];
  let seq = 0;
  const newLinkId = () => `plk_${(++seq).toString(36).padStart(4, "0")}` as Id<"personLink">;

  if (world.demo) {
    const ago = (d: number) => new Date(world.now.getTime() - d * DAY);
    const seed = (
      input: Omit<Parameters<typeof createLinkRequest>[0], "requesterTenantName">,
      daysAgo: number,
      then?: (l: PersonLink) => PersonLink,
    ) => {
      const person = personOr(input.personId)!;
      const r = createLinkRequest(
        { ...input, requesterTenantName: tenantName(input.requesterTenantId) },
        { id: newLinkId(), now: ago(daysAgo), person, existing: links },
      );
      if (r.ok) links.push(then ? then(r.link) : r.link);
    };
    const ok = <T>(r: { ok: true; link: T } | { ok: false; reason: string }): T => {
      if (!r.ok) throw new Error(r.reason);
      return r.link;
    };
    // Ace Tennis Club asks Sara about Layla — pending (the family approval sheet's demo).
    seed(
      {
        personId: "per_01JLAYLA4B2C" as Id<"person">,
        requesterTenantId: "ten_ace" as Id<"tenant">,
        requestedByUserId: "usr_reem" as Id<"user">,
        requesterAthleteId: null,
        requestedFields: ["name", "dateOfBirth", "sportHistory", "certificates"],
        purpose:
          "Layla has joined our Saturday squad — her tennis history helps us place her at the right level.",
      },
      2,
    );
    // Gulf Swim Club linked to Zain — Nadia shared name + sport history only.
    seed(
      {
        personId: "per_01JZAIN7F3K9" as Id<"person">,
        requesterTenantId: "ten_gulf" as Id<"tenant">,
        requestedByUserId: "usr_gulf_coach" as Id<"user">,
        requesterAthleteId: null,
        requestedFields: ["name", "dateOfBirth", "sportHistory", "certificates"],
        purpose: "Zain swims for our club in the summer gala series.",
      },
      21,
      (l) =>
        ok(
          decideLink(
            l,
            {
              approve: true,
              fields: ["name", "sportHistory"],
              byUserId: "usr_nadia" as Id<"user">,
            },
            ago(20),
          ),
        ),
    );
    // Ace asked about Adam last season; Sara later revoked it.
    seed(
      {
        personId: "per_01JADAM0K2P7" as Id<"person">,
        requesterTenantId: "ten_ace" as Id<"tenant">,
        requestedByUserId: "usr_reem" as Id<"user">,
        requesterAthleteId: null,
        requestedFields: ["name", "dateOfBirth"],
        purpose: "Adam came to our holiday tennis camp.",
      },
      90,
      (l) =>
        ok(
          endLink(
            ok(
              decideLink(
                l,
                { approve: true, fields: ["name"], byUserId: "usr_sara" as Id<"user"> },
                ago(88),
              ),
            ),
            { side: "family", userId: "usr_sara" as Id<"user"> },
            ago(40),
          ),
        ),
    );
    // Elite (sent): Rami at Dubai Hawks — approved; Mia at Gulf Swim Club — pending.
    seed(
      {
        personId: "per_01JRAMI9HAWK" as Id<"person">,
        requesterTenantId: eliteId,
        requestedByUserId: "usr_hessa" as Id<"user">,
        requesterAthleteId: null,
        requestedFields: ["name", "dateOfBirth", "sportHistory", "certificates"],
        purpose:
          "Rami is trialling for our U12 squad; his club history helps us assess him fairly.",
      },
      12,
      (l) =>
        ok(
          decideLink(
            l,
            {
              approve: true,
              fields: ["name", "sportHistory", "certificates"],
              byUserId: "usr_hawks_parent" as Id<"user">,
            },
            ago(10),
          ),
        ),
    );
    seed(
      {
        personId: "per_01JMIAGULF22" as Id<"person">,
        requesterTenantId: eliteId,
        requestedByUserId: "usr_reem" as Id<"user">,
        requesterAthleteId: null,
        requestedFields: ["name", "sportHistory"],
        purpose: "Mia is joining Elite Aquatics for the winter term.",
      },
      3,
    );
    for (const [d, hint, found] of [
      [12, "…HAWK", true],
      [3, "…LF22", true],
      [3, "…LF23", false],
    ] as const)
      lookupLog.push({
        at: ago(d).toISOString(),
        callerKey: lookupCallerKey(eliteId, d === 12 ? "usr_hessa" : "usr_reem"),
        tenantId: eliteId,
        userId: (d === 12 ? "usr_hessa" : "usr_reem") as Id<"user">,
        queriedHint: hint,
        found,
        limited: false,
      });
  }

  // --- access -------------------------------------------------------------------------------------
  const academy = (u: User) => {
    const a = ctx.active(u);
    return { tenantId: a.tenant.id, tenantName: a.tenant.name, role: a.consoleRole };
  };
  const need = (u: User, p: "person_links.view" | "person_links.request", what: string) => {
    const a = academy(u);
    if (!a.role) throw new ApiError("permission_denied", "This account has no console access");
    if (!roleCan(a.role, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
    return a;
  };

  function lookup(u: User, q: { personId: string; dateOfBirth: string }, tenantId: Id<"tenant">) {
    const key = lookupCallerKey(tenantId, u.id);
    const at = now();
    const entry = (found: boolean, limited: boolean): LookupLogEntry => ({
      at: at.toISOString(),
      callerKey: key,
      tenantId,
      userId: u.id,
      queriedHint: queriedHint(q.personId),
      found,
      limited,
    });
    const limit = rateLimitState(lookupLog, key, at);
    if (!limit.allowed) {
      lookupLog.push(entry(false, true));
      recordAudit({
        action: "person.looked_up",
        target: {
          type: "person_link",
          id: "lookup",
          label: `Academorix ID ${queriedHint(q.personId)}`,
        },
        after: { found: null, limited: true },
      });
      throw new ApiError(
        "resource_exhausted",
        `Too many lookups — try again in ${Math.ceil(limit.retryAfterMs / 60_000)} min`,
      );
    }
    const result = lookupPerson(registry, q);
    lookupLog.push(entry(result.found, false));
    recordAudit({
      action: "person.looked_up",
      target: {
        type: "person_link",
        id: "lookup",
        label: `Academorix ID ${queriedHint(q.personId)}`,
      },
      after: { found: result.found },
    });
    return result;
  }

  // --- views ------------------------------------------------------------------------------------------
  function academyView(l: PersonLink, u: User, tenantId: string): PersonLinkView {
    const status = effectiveLinkStatus(l, now());
    const person = personOr(l.personId)!;
    const direction = l.requesterTenantId === tenantId ? "sent" : "received";
    const home = direction === "received" ? eliteAthlete(person.homeAthleteId) : undefined;
    const source = sourceOf(person);
    const sharedName =
      direction === "sent" && status === "approved" && l.grantedFields.includes("name") && source
        ? `${source.firstName} ${source.lastName}`
        : null;
    const requester = world.users.find((x) => x.id === l.requestedByUserId);
    return {
      ...l,
      status,
      displayId: formatAcademorixId(l.personId),
      direction,
      personName: home ? `${home.firstName} ${home.lastName}` : sharedName,
      athleteId: home?.id ?? null,
      requestedByName:
        direction === "sent"
          ? requester
            ? `${requester.firstName} ${requester.lastName}`
            : null
          : null,
      canReadShared: direction === "sent" && status === "approved",
      canWithdraw:
        direction === "sent" &&
        (status === "pending" || status === "approved") &&
        roleCan(academy(u).role, "person_links.request"),
    };
  }

  function familyView(l: PersonLink, u: User): FamilyLinkRequest {
    const person = personOr(l.personId)!;
    const a = eliteAthlete(person.homeAthleteId)!;
    const d = decidersOf(person);
    const status = effectiveLinkStatus(l, now());
    const mine = d.userIds.includes(u.id);
    return {
      id: l.id,
      athleteId: a.id,
      athleteName: `${a.firstName} ${a.lastName}`,
      displayId: formatAcademorixId(l.personId),
      requesterTenantName: l.requesterTenantName,
      purpose: l.purpose,
      requestedFields: l.requestedFields,
      grantedFields: l.grantedFields,
      status,
      createdAt: l.createdAt,
      expiresAt: l.expiresAt,
      decidedAt: l.decidedAt,
      decidedBy: d.who,
      canDecide: mine && status === "pending",
      canRevoke: mine && (status === "approved" || status === "pending"),
    };
  }

  /** Links the caller decides on (their children's, or their own as an adult). */
  const decidable = (u: User) =>
    links.filter((l) => {
      const p = personOr(l.personId);
      return !!p && p.homeTenantId === eliteId && decidersOf(p).userIds.includes(u.id);
    });
  const decidableOr404 = (u: User, id: string) => {
    const l = decidable(u).find((x) => x.id === id);
    if (!l) throw new ApiError("not_found", "Request not found");
    return l;
  };
  const replace = (next: PersonLink) => {
    links[links.findIndex((x) => x.id === next.id)] = next;
    return next;
  };
  const athleteScope = (athleteId: string) => {
    const en = world.enrollments.find((e) => e.athleteId === athleteId && e.endedOn === null);
    return en ? world.teams.find((t) => t.id === en.teamId)?.scopePath : undefined;
  };

  // --- methods ------------------------------------------------------------------------------------------
  const methods: Methods = {
    lookupAcademorixId: (input) =>
      run(() => {
        const u = currentUser();
        const a = need(u, "person_links.request", "look up Academorix IDs");
        return lookup(u, input, a.tenantId);
      }),

    requestPersonLink: (input) =>
      idempotent("requestPersonLink", input.idempotencyKey, () => {
        const u = currentUser();
        const a = need(u, "person_links.request", "request Academorix ID links");
        const { found } = lookup(u, input, a.tenantId);
        if (!found) throw new ApiError("not_found", GENERIC_MISS);
        const person = personOr(normalizeAcademorixId(input.personId)!)!;
        if (input.athleteId && (a.tenantId !== eliteId || !eliteAthlete(input.athleteId)))
          throw new ApiError("invalid_argument", "That athlete isn't at your academy");
        const r = createLinkRequest(
          {
            personId: person.id,
            requesterTenantId: a.tenantId,
            requesterTenantName: a.tenantName,
            requestedByUserId: u.id,
            requesterAthleteId: input.athleteId ?? null,
            requestedFields: input.fields,
            purpose: input.purpose,
          },
          { id: newLinkId(), now: now(), person, existing: links },
        );
        if (!r.ok) throw new ApiError("failed_precondition", r.reason);
        links.push(r.link);
        recordAudit({
          action: "person_link.requested",
          target: {
            type: "person_link",
            id: r.link.id,
            label: `Academorix ID ${formatAcademorixId(person.id)}`,
          },
          after: auditSnapshot({
            requestedFields: r.link.requestedFields,
            purpose: r.link.purpose,
          }),
          idempotencyKey: input.idempotencyKey,
        });
        return academyView(r.link, u, a.tenantId);
      }),

    personLinks: () =>
      run(() => {
        const u = currentUser();
        const a = need(u, "person_links.view", "see Academorix ID links");
        const ours = new Set(
          registry.filter((p) => p.homeTenantId === a.tenantId).map((p) => p.id),
        );
        const newest = (x: PersonLink, y: PersonLink) => y.createdAt.localeCompare(x.createdAt);
        const limit = rateLimitState(lookupLog, lookupCallerKey(a.tenantId, u.id), now());
        return {
          sent: links
            .filter((l) => l.requesterTenantId === a.tenantId)
            .sort(newest)
            .map((l) => academyView(l, u, a.tenantId)),
          received: links
            .filter((l) => ours.has(l.personId) && l.requesterTenantId !== a.tenantId)
            .sort(newest)
            .map((l) => academyView(l, u, a.tenantId)),
          lookups: [...lookupLog]
            .reverse() // newest first among equal timestamps (the sort is stable)
            .filter((e) => e.tenantId === a.tenantId)
            .sort((x, y) => y.at.localeCompare(x.at))
            .slice(0, 50)
            .map((e) => ({
              at: e.at,
              byName: ctx.userName(e.userId),
              queriedHint: e.queriedHint,
              found: e.found,
              limited: e.limited,
            })),
          can: { request: roleCan(a.role, "person_links.request") },
          limit: {
            max: LOOKUP_LIMIT.max,
            remaining: limit.remaining,
            windowMinutes: LOOKUP_LIMIT.windowMs / 60_000,
          },
        };
      }),

    withdrawPersonLink: (input) =>
      idempotent("withdrawPersonLink", input.idempotencyKey, () => {
        const u = currentUser();
        const a = need(u, "person_links.request", "withdraw link requests");
        const l = links.find((x) => x.id === input.linkId && x.requesterTenantId === a.tenantId);
        if (!l) throw new ApiError("not_found", "Link not found");
        const r = endLink(l, { side: "requester", userId: u.id }, now());
        if (!r.ok) throw new ApiError("failed_precondition", r.reason);
        replace(r.link);
        recordAudit({
          action: "person_link.ended",
          target: {
            type: "person_link",
            id: l.id,
            label: `Academorix ID ${formatAcademorixId(l.personId)}`,
          },
          before: { status: effectiveLinkStatus(l, now()) },
          after: { status: r.link.status },
          idempotencyKey: input.idempotencyKey,
        });
        return academyView(r.link, u, a.tenantId);
      }),

    sharedPersonRecord: (linkId) =>
      run(() => {
        const u = currentUser();
        const a = need(u, "person_links.view", "see shared records");
        const l = links.find((x) => x.id === linkId && x.requesterTenantId === a.tenantId);
        const person = l ? personOr(l.personId) : undefined;
        const source = person ? sourceOf(person) : null;
        const shared = l && source ? readShared(l, source, now()) : null;
        if (!l || !shared) throw new ApiError("not_found", "Nothing is shared on this link");
        recordAudit({
          action: "person_link.shared_read",
          target: {
            type: "person_link",
            id: l.id,
            label: `Academorix ID ${formatAcademorixId(l.personId)}`,
          },
          after: { fields: shared.fields },
        });
        return shared;
      }),

    // --- family ---------------------------------------------------------------------------------------
    myAcademorixIds: () =>
      run(() => {
        const u = currentUser();
        const mineAthletes = new Set([
          ...world.guardians.filter((g) => g.userId === u.id).map((g) => g.athleteId),
          ...(world.athleteLogins.get(u.id) ? [world.athleteLogins.get(u.id)!] : []),
        ]);
        const people = registry
          .filter((p) => p.homeTenantId === eliteId && mineAthletes.has(p.homeAthleteId))
          .map((p) => {
            const a = eliteAthlete(p.homeAthleteId)!;
            return {
              athleteId: a.id,
              name: `${a.firstName} ${a.lastName}`,
              personId: p.id,
              displayId: formatAcademorixId(p.id),
            };
          });
        const order = { pending: 0, approved: 1 } as Record<string, number>;
        const requests = decidable(u)
          .map((l) => familyView(l, u))
          .sort(
            (x, y) =>
              (order[x.status] ?? 2) - (order[y.status] ?? 2) ||
              y.createdAt.localeCompare(x.createdAt),
          );
        return { people, requests };
      }),

    decidePersonLink: (input) =>
      idempotent("decidePersonLink", input.idempotencyKey, () => {
        const u = currentUser();
        const l = decidableOr404(u, input.linkId);
        const r = decideLink(
          l,
          { approve: input.approve, fields: input.fields, byUserId: u.id },
          now(),
        );
        if (!r.ok)
          throw new ApiError(input.approve ? "invalid_argument" : "failed_precondition", r.reason);
        replace(r.link);
        const person = personOr(l.personId)!;
        recordAudit({
          action: "person_link.decided",
          target: {
            type: "person_link",
            id: l.id,
            label: `${l.requesterTenantName} · Academorix ID ${formatAcademorixId(l.personId)}`,
            athleteId: person.homeAthleteId,
          },
          before: { status: l.status, grantedFields: l.grantedFields },
          after: { status: r.link.status, grantedFields: r.link.grantedFields as ShareField[] },
          idempotencyKey: input.idempotencyKey,
          scopePath: athleteScope(person.homeAthleteId),
        });
        return familyView(r.link, u);
      }),

    revokePersonLink: (input) =>
      idempotent("revokePersonLink", input.idempotencyKey, () => {
        const u = currentUser();
        const l = decidableOr404(u, input.linkId);
        const r = endLink(l, { side: "family", userId: u.id }, now());
        if (!r.ok) throw new ApiError("failed_precondition", r.reason);
        replace(r.link);
        const person = personOr(l.personId)!;
        recordAudit({
          action: "person_link.ended",
          target: {
            type: "person_link",
            id: l.id,
            label: `${l.requesterTenantName} · Academorix ID ${formatAcademorixId(l.personId)}`,
            athleteId: person.homeAthleteId,
          },
          before: { status: effectiveLinkStatus(l, now()), grantedFields: l.grantedFields },
          after: { status: r.link.status, grantedFields: [] },
          idempotencyKey: input.idempotencyKey,
          scopePath: athleteScope(person.homeAthleteId),
        });
        return familyView(r.link, u);
      }),
  };

  return { methods, state: { registry, links, lookupLog } };
}
