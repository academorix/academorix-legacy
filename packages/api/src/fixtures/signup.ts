import {
  ACADEMORIX_SCOPE_PRESETS,
  ACADEMY_PLANS,
  PLAN_LIMIT_FIELD,
  SIGNUP_COUNTRY_CURRENCY,
  isSelfServePlan,
  normalizeWorkspaceSlug,
  planLimitFailure,
  validateAcademySignup,
  workspaceSlugProblem,
  type AcademyPlanId,
  type Id,
  type PlanLimitKind,
  type SignupCountry,
  type SignupLanguage,
  type SportKey,
  type Tenant,
  type User,
} from "@academorix/domain";

import { ApiError } from "../errors";
import type { AcademyPlanView, SignupApi, WorkspaceSlugAvailability } from "../signup";
import type { World } from "./world";

/*
 * Self-serve sign-up for the fixture adapter.
 *
 * The demo world holds one academy's worth of data (Elite). Sign-up therefore works in two
 * halves: on the demo world the account is registered, "emailed" a link (an in-memory outbox)
 * and verified, and the academy is created in memory; the app then persists the returned
 * `FixtureAcademySpec` (see `onAcademyCreated`) and rebuilds the adapter from it with
 * `createFixtureClient({ academy })`, which starts from a BLANK world: the new academy, its one
 * branch, the owner, and nothing else — so a new owner never sees the demo academy's data.
 */

/** Everything needed to rebuild a self-served academy after a reload. Contains no secret. */
export interface FixtureAcademySpec {
  version: 1;
  plan: AcademyPlanId;
  tenant: {
    id: Id<"tenant">;
    accountId: Id<"account">;
    slug: string;
    name: string;
    sports: readonly SportKey[];
    country: SignupCountry;
    language: SignupLanguage;
  };
  branch: { scopeId: Id<"scope">; name: string };
  owner: {
    id: Id<"user">;
    email: string;
    firstName: string;
    lastName: string;
    locale: SignupLanguage;
  };
}

export interface SignupModuleContext {
  world: World;
  currentUser(): User;
  run<T>(fn: () => T): Promise<T>;
  idempotent<T>(method: string, key: string, fn: () => T): Promise<T>;
  /** Make `token` the adapter's session (the fixture's verification signs the browser in). */
  signInAs(user: User): string;
  /** Called with the new academy so the app can persist it and rebuild the adapter. */
  onAcademyCreated?: (spec: FixtureAcademySpec) => void;
}

interface Pending {
  email: string;
  firstName: string;
  lastName: string;
  locale: SignupLanguage;
  token: string;
  method: "password" | "magic_link";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PER_EMAIL_LIMIT = 5;
const bad = (message: string, field?: string) =>
  new ApiError("invalid_argument", message, field ? [{ field, message }] : []);

let seq = 0;
const randomToken = () =>
  `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** A plan-limit refusal, shaped like the backend's (`failed_precondition` + `plan_limit`). */
export function planLimitError(message: string, kind: PlanLimitKind): ApiError {
  return new ApiError("failed_precondition", message, [{ field: PLAN_LIMIT_FIELD, message: kind }]);
}

/** Throws the upgrade prompt when adding `adding` more `kind` would pass the world's plan. */
export function assertPlanRoom(world: World, kind: PlanLimitKind, used: number, adding = 1) {
  if (!world.academyPlan) return;
  const why = planLimitFailure(world.academyPlan, kind, used, adding);
  if (why) throw planLimitError(why, kind);
}

export function academyPlanView(world: World): AcademyPlanView {
  const plan = world.academyPlan;
  const athletes = world.athletes.filter((a) => a.status !== "archived").length;
  return {
    plan,
    name: plan ? ACADEMY_PLANS[plan].name : "Custom",
    limits: plan ? ACADEMY_PLANS[plan].limits : null,
    usage: {
      branches: world.branches.length,
      athletes,
      staffLogins: world.consoleRoles.size,
    },
  };
}

export function signupModule(ctx: SignupModuleContext) {
  const { world, currentUser, run, idempotent } = ctx;
  const pending = new Map<string, Pending>();
  const outbox = new Map<string, { kind: "verify_email" | "magic_link"; url: string }>();
  const attempts = new Map<string, number>();

  const taken = (slug: string) => world.tenancy.tenants.some((t) => t.slug === slug);

  const suggest = (slug: string): string | null => {
    const base = slug.replace(/-\d+$/, "").slice(0, 36) || "academy";
    for (let i = 2; i < 100; i++) {
      const s = `${base}-${i}`;
      if (!workspaceSlugProblem(s) && !taken(s)) return s;
    }
    return null;
  };

  const availability = (raw: string): WorkspaceSlugAvailability => {
    const slug = normalizeWorkspaceSlug(raw);
    const problem = workspaceSlugProblem(slug);
    if (problem) return { slug, available: false, reason: problem, suggestion: null };
    if (taken(slug)) return { slug, available: false, reason: "taken", suggestion: suggest(slug) };
    return { slug, available: true, reason: null, suggestion: null };
  };

  const deliver = (p: Pending) =>
    outbox.set(p.email, {
      kind: p.method === "password" ? "verify_email" : "magic_link",
      url: `/sign-up?verify=${encodeURIComponent(p.token)}&email=${encodeURIComponent(p.email)}`,
    });

  const countAttempt = (email: string) => {
    const n = (attempts.get(email) ?? 0) + 1;
    attempts.set(email, n);
    if (n > PER_EMAIL_LIMIT)
      throw new ApiError("resource_exhausted", "Too many attempts. Try again in an hour.");
  };

  const methods: SignupApi = {
    registerAccount: (input) =>
      run(() => {
        const email = input.email.trim().toLowerCase();
        if (!EMAIL.test(email) || email.length > 254)
          throw bad("Enter a valid email address", "email");
        if (!input.firstName.trim()) throw bad("Enter your first name", "firstName");
        if (!input.lastName.trim()) throw bad("Enter your last name", "lastName");
        if (input.password !== null && input.password.length < 12)
          throw bad("Use at least 12 characters", "password");
        if (!isSelfServePlan(input.plan))
          throw new ApiError("failed_precondition", "This plan starts with a demo");
        countAttempt(email);
        const method = input.password === null ? "magic_link" : "password";
        // Same answer for an address that already has an account (no enumeration); nothing is
        // "sent" to it here — the live service emails a sign-in reminder instead.
        if (world.users.some((u) => u.email.toLowerCase() === email))
          return { status: "verification_sent" as const, email, method };
        const p: Pending = {
          email,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          locale: input.locale,
          token: randomToken(),
          method,
        };
        pending.set(p.token, p);
        deliver(p);
        return { status: "verification_sent" as const, email, method };
      }),

    resendVerification: (input) =>
      run(() => {
        const email = input.email.trim().toLowerCase();
        countAttempt(email);
        const p = [...pending.values()].find((x) => x.email === email);
        if (p) {
          pending.delete(p.token);
          p.token = randomToken();
          pending.set(p.token, p);
          deliver(p);
        }
        return { status: "verification_sent" as const };
      }),

    signupOutbox: (email) => run(() => outbox.get(email.trim().toLowerCase()) ?? null),

    verifyAccount: (input) =>
      run(() => {
        const p = pending.get(input.token);
        if (!p) throw new ApiError("failed_precondition", "That link has expired. Send a new one.");
        pending.delete(p.token);
        outbox.delete(p.email);
        const user: User = {
          id: `usr_${randomToken()}` as Id<"user">,
          firstName: p.firstName,
          lastName: p.lastName,
          email: p.email,
          phone: null,
          avatarUrl: null,
          locale: p.locale,
        };
        world.users.push(user);
        return { token: ctx.signInAs(user) };
      }),

    workspaceSlugAvailability: (slug) => run(() => availability(slug)),

    createAcademy: (input) =>
      idempotent("createAcademy", input.idempotencyKey, () => {
        const u = currentUser();
        const errors = validateAcademySignup(input);
        if (errors.length) throw new ApiError("invalid_argument", errors[0]!.message, errors);
        if (!isSelfServePlan(input.plan))
          throw new ApiError("failed_precondition", "This plan starts with a demo");
        const a = availability(input.slug);
        if (!a.available)
          throw new ApiError(
            "failed_precondition",
            a.reason === "taken" ? "That address is taken" : "That address can't be used",
            [{ field: "slug", message: a.reason ?? "invalid" }],
          );
        const slug = a.slug;
        const key = slug.replace(/-/g, "_");
        const spec: FixtureAcademySpec = {
          version: 1,
          plan: input.plan,
          tenant: {
            id: `ten_${key}` as Id<"tenant">,
            accountId: `acc_${key}` as Id<"account">,
            slug,
            name: input.name.trim(),
            sports: [...input.sports],
            country: input.country,
            language: input.language,
          },
          branch: { scopeId: `scp_${key}_main` as Id<"scope">, name: "Main branch" },
          owner: {
            id: u.id,
            email: u.email,
            firstName: u.firstName,
            lastName: u.lastName,
            locale: u.locale,
          },
        };
        // In memory on this world too, so the slug is taken for the rest of the session.
        const tenant = specTenant(spec);
        world.tenancy.tenants.push(tenant);
        world.tenancy.accounts.push({
          id: tenant.accountId,
          name: tenant.name,
          tenantIds: [tenant.id],
        });
        world.tenancy.trees.set(tenant.id, specScopes(spec));
        world.tenancy.scopeConfigs.set(tenant.id, {
          enabled: [...ACADEMORIX_SCOPE_PRESETS.branches.enabled],
        });
        world.tenancy.flags.set(tenant.id, specFlags());
        world.tenancy.memberships.push({
          userId: u.id,
          tenantId: tenant.id,
          personas: [],
          consoleRole: "owner",
          grants: [{ role: "owner", scopePath: slug, expiresAt: null }],
        });
        ctx.onAcademyCreated?.(spec);
        const plan = ACADEMY_PLANS[spec.plan];
        return {
          tenantId: tenant.id,
          slug,
          name: tenant.name,
          plan: {
            plan: spec.plan,
            name: plan.name,
            limits: plan.limits,
            usage: { branches: 1, athletes: 0, staffLogins: 1 },
          },
        };
      }),

    academyPlan: () =>
      run(() => {
        currentUser();
        return academyPlanView(world);
      }),
  };

  return { methods };
}

// ---------------------------------------------------------------------------------------------
// The blank world a self-served academy starts from.

function specTenant(spec: FixtureAcademySpec): Tenant {
  return {
    id: spec.tenant.id,
    accountId: spec.tenant.accountId,
    slug: spec.tenant.slug,
    name: spec.tenant.name,
    businessType: spec.tenant.sports.length > 1 ? "multi_sport" : "academy",
    logoUrl: null,
    brandColor: "#0E7C66",
    reportingCurrency: SIGNUP_COUNTRY_CURRENCY[spec.tenant.country],
    sports: spec.tenant.sports.map((sportKey) => ({ sportKey, enabled: true })),
  };
}

function specScopes(spec: FixtureAcademySpec) {
  const root = {
    id: `scp_${spec.tenant.slug.replace(/-/g, "_")}` as Id<"scope">,
    tenantId: spec.tenant.id,
    type: "academy",
    name: spec.tenant.name,
    path: spec.tenant.slug,
    parentId: null,
    status: "active" as const,
  };
  return [
    root,
    {
      id: spec.branch.scopeId,
      tenantId: spec.tenant.id,
      type: "branch",
      name: spec.branch.name,
      path: `${spec.tenant.slug}.main`,
      parentId: root.id,
      status: "active" as const,
    },
  ];
}

const specFlags = () => ({ multiBranch: false, aiPreview: false, onlinePayments: false });

/** Whether a stored value is a spec this build can rebuild (localStorage is untrusted input). */
export function isFixtureAcademySpec(v: unknown): v is FixtureAcademySpec {
  if (!v || typeof v !== "object") return false;
  const s = v as Partial<FixtureAcademySpec>;
  return (
    s.version === 1 &&
    isSelfServePlan(s.plan) &&
    typeof s.tenant?.slug === "string" &&
    !workspaceSlugProblem(s.tenant.slug) &&
    typeof s.tenant.name === "string" &&
    Array.isArray(s.tenant.sports) &&
    typeof s.tenant.country === "string" &&
    s.tenant.country in SIGNUP_COUNTRY_CURRENCY &&
    typeof s.owner?.id === "string" &&
    s.owner.id.startsWith("usr_") &&
    typeof s.owner.email === "string" &&
    typeof s.branch?.scopeId === "string"
  );
}

/**
 * Turn a freshly built demo world into the self-served academy, in place, BEFORE any module is
 * built on it: every record list is emptied, then the academy, its branch, the owner and one
 * current season (so teams can be added straight away) are put back.
 */
export function makeBlankAcademy(world: World, spec: FixtureAcademySpec): World {
  for (const [key, value] of Object.entries(world)) {
    if (key === "regions" || key === "now" || key === "tenant" || key === "tenancy") continue;
    if (Array.isArray(value)) value.length = 0;
    else if (value instanceof Map) value.clear();
  }
  const tenant = specTenant(spec);
  const scopes = specScopes(spec);
  const [root, branchNode] = scopes;
  world.tenant = tenant;
  world.academyPlan = spec.plan;
  world.demo = false;
  world.scopes.push(...scopes.map(({ tenantId: _t, status: _s, ...n }) => n));
  // A self-served academy has no organization level; the fixture's branch records want one, so
  // the root stands in as the (default) organization.
  world.organizations.push({
    scopeId: root!.id,
    name: tenant.name,
    isDefault: true,
    brandColor: null,
  });
  const region =
    world.regions.find((r) => r.countries?.includes(spec.tenant.country)) ?? world.regions[0]!;
  world.branches.push({
    scopeId: branchNode!.id,
    organizationScopeId: root!.id,
    regionId: region.id,
    name: spec.branch.name,
    address: "",
    city: "",
    sports: [...spec.tenant.sports],
    capacity: null,
    facilities: [],
  });
  const y = world.now.getMonth() >= 7 ? world.now.getFullYear() : world.now.getFullYear() - 1;
  world.seasons.push({
    id: "sea_current" as Id<"season">,
    organizationScopeId: root!.id,
    name: `${y}/${String(y + 1).slice(2)}`,
    status: "active",
    startsOn: `${y}-09-01`,
    endsOn: `${y + 1}-06-30`,
    ageCutoff: `${y}-12-31`,
    registrationOpensAt: null,
    registrationClosesAt: null,
  });
  world.users.push({
    id: spec.owner.id,
    firstName: spec.owner.firstName,
    lastName: spec.owner.lastName,
    email: spec.owner.email,
    phone: null,
    avatarUrl: null,
    locale: spec.owner.locale,
  });
  world.consoleRoles.set(spec.owner.id, "owner");
  world.tenancy = {
    accounts: [{ id: tenant.accountId, name: tenant.name, tenantIds: [tenant.id] }],
    tenants: [tenant],
    trees: new Map([[tenant.id, world.scopes]]),
    scopeConfigs: new Map([
      [tenant.id, { enabled: [...ACADEMORIX_SCOPE_PRESETS.branches.enabled] }],
    ]),
    memberships: [],
    flags: new Map([[tenant.id, specFlags()]]),
  };
  return world;
}
