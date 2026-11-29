import type { AccessRole } from "../contracts/access";
import type {
  DirectoryApi,
  DirectoryAttributeMap,
  DirectoryConnection,
  DirectoryDomain,
  DirectoryGroupMapping,
  DirectoryGroupRow,
  ProvisioningError,
  ProvisioningStatus,
  SignInTestRun,
  SignInTestStep,
} from "../contracts/directory";
import type { AuthorityReach } from "../contracts/session";
import type { DirectoryField, DirectoryGroup } from "../contracts/settings";
import { ApiError, type ApiFieldError } from "../core/errors";
import { sha256Hex } from "../core/sha256";
import { isAdministrator, isSuspended } from "./access";
import { adminOf, recordAudit } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
import { CERTIFICATE, daysUntil, groupsOf } from "./directory-data";
import { tally, type DirectoryPush } from "./directory-rules";
import { NAMED_SPORT_KEYS } from "../core/sports";
import { addDays } from "./reach";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import { opsOf, type StoredDirectory, type StoredDomain, type StoredScim } from "./ops-state";
import { WORLDS, type World } from "./world";

/*
 * DIRECTORY and PROVISIONING on sample data. Nothing is called: the provider is a rule of this
 * file. A sign-in address (or issuer) with `unreachable` or `timeout` in it does not answer, one
 * with `expired` (or a certificate that says so) has an expired certificate; otherwise the provider
 * answers and its certificate is the sample's. A provisioning sync takes eight seconds of the
 * fixture's clock, and what the provider pushes goes through `directory-rules.ts`: it never makes or
 * changes an administrator and never lifts a suspension.
 */

const FIELDS: readonly { field: keyof DirectoryAttributeMap; optional: boolean }[] = [
  { field: "email", optional: false },
  { field: "name", optional: false },
  { field: "groups", optional: false },
];
/** The fields the sign-in test and the settings page show (the older five, the sample's own). */
const TEST_FIELDS: readonly { field: DirectoryField; optional: boolean }[] = [
  { field: "unique_id", optional: false },
  { field: "email", optional: false },
  { field: "name", optional: false },
  { field: "department", optional: true },
  { field: "groups", optional: false },
];
const ROLES: readonly AccessRole[] = [
  "chairman",
  "head_of_licensing",
  "approver",
  "inspector",
  "reviewer",
  "safeguarding_lead",
  "analyst",
  "call_centre",
  "auditor",
];
const SENSITIVE: readonly AccessRole[] = ["approver", "safeguarding_lead", "auditor"];
const MAX_GROUPS = 40;
const SYNC_MS = 8000;
const NEVER_ASKED =
  /national|identity|passport|\bid[-_ ]?number|phone|mobile|tel\b|photo|picture|avatar/i;
const DEFAULT_ATTRIBUTES: DirectoryAttributeMap = {
  email: "mail",
  name: "displayName",
  groups: "groups",
};
const DOMAIN = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);
const iso = (ms: number) => new Date(ms).toISOString();

function manager(rt: FixtureRuntime): Caller {
  const caller = rt.caller("settings");
  if (!caller.official.can.manageSettings)
    throw new ApiError("permission_denied", "Your role cannot open sign-in settings.");
  return caller;
}

const protocolOf = (world: World): "saml" | "oidc" =>
  world.profile.signInMethods[0]?.kind === "saml" ? "saml" : "oidc";

const wholeReach: AuthorityReach = { allReach: true, officeIds: [], areaIds: [], sports: null };

/** A group's reach as the sample world keeps it (`all`, an office, an area) written as a grant. */
const grantOf = (r: DirectoryGroup["reach"]): AuthorityReach =>
  r.kind === "all"
    ? wholeReach
    : r.kind === "office"
      ? { allReach: false, officeIds: [r.officeId], areaIds: [], sports: null }
      : { allReach: false, officeIds: [], areaIds: [r.areaId], sports: null };

/** A grant as the settings page draws it: the first office or area it names. */
const kindOf = (g: AuthorityReach): DirectoryGroup["reach"] =>
  g.allReach
    ? { kind: "all" }
    : g.officeIds[0]
      ? { kind: "office", officeId: g.officeIds[0] }
      : g.areaIds[0]
        ? { kind: "area", areaId: g.areaIds[0] }
        : { kind: "all" };

/** The fingerprint ending as a provider's own tools show it: `9C:41:7E`. */
const endingOf = (hex: string) =>
  hex
    .slice(-6)
    .toUpperCase()
    .replace(/(..)(?=.)/g, "$1:");

/** What the connection is now: what was saved, else the sample world's own. */
export interface EffectiveDirectory {
  protocol: "saml" | "oidc";
  label: string;
  /** The address the sign-in test reaches: the SAML sign-in address, or the OIDC issuer. */
  url: string | null;
  saml: { entityId: string; signInUrl: string; fingerprintEnding: string; validTo: string } | null;
  oidc: { issuer: string; clientId: string; secretSet: boolean } | null;
  attributeMap: DirectoryAttributeMap;
  attributes: { field: DirectoryField; attribute: string; optional: boolean }[];
  jit: boolean;
  groups: DirectoryGroup[];
  grants: { group: string; role: AccessRole; reach: AuthorityReach }[];
  saved: StoredDirectory | null;
}

const asTestFields = (map: DirectoryAttributeMap) =>
  TEST_FIELDS.map((f) => ({
    field: f.field,
    attribute:
      f.field === "unique_id"
        ? "NameID, persistent"
        : f.field === "department"
          ? "department"
          : map[f.field],
    optional: f.optional,
  }));

export function effectiveDirectory(rt: FixtureRuntime, world: World): EffectiveDirectory {
  const stored = opsOf(rt).directory;
  // A demo stored before this shape existed has none of it: the sample stands.
  const saved = stored && stored.attributeMap ? stored : null;
  const defaults = groupsOf(world);
  if (!saved) {
    const base = protocolOf(world);
    const host = world.def.directory.host;
    return {
      protocol: base,
      label: world.def.directory.provider.en,
      url: `${host}/${base}/metadata`,
      saml:
        base === "saml"
          ? {
              entityId: `${host}/idp`,
              signInUrl: `${host}/saml/sso`,
              fingerprintEnding: CERTIFICATE.ending,
              validTo: CERTIFICATE.validTo,
            }
          : null,
      oidc:
        base === "oidc" ? { issuer: `${host}/oidc`, clientId: "oversight", secretSet: true } : null,
      attributeMap: DEFAULT_ATTRIBUTES,
      attributes: asTestFields(DEFAULT_ATTRIBUTES),
      jit: false,
      groups: defaults,
      grants: defaults.map((g) => ({ group: g.group, role: g.role, reach: grantOf(g.reach) })),
      saved: null,
    };
  }
  const grants = saved.groupToRole.map((g) => ({
    group: g.group,
    role: g.role as AccessRole,
    reach: g.reach,
  }));
  return {
    protocol: saved.protocol,
    label: saved.label,
    url: saved.saml?.signInUrl ?? saved.oidc?.issuer ?? null,
    saml: saved.saml
      ? {
          entityId: saved.saml.entityId,
          signInUrl: saved.saml.signInUrl,
          fingerprintEnding: endingOf(saved.saml.fingerprint),
          validTo: saved.saml.validTo,
        }
      : null,
    oidc: saved.oidc,
    attributeMap: saved.attributeMap,
    attributes: asTestFields(saved.attributeMap),
    jit: saved.jit,
    groups: grants.map((g) => {
      const known = defaults.find((d) => d.group === g.group);
      return {
        group: g.group,
        role: g.role,
        reach: kindOf(g.reach),
        people: known?.people ?? 0,
        twoAdministrators: SENSITIVE.includes(g.role),
      };
    }),
    grants,
    saved,
  };
}

/** The test, as typed steps. Stops at the first step that fails. */
export function signInSteps(rt: FixtureRuntime, world: World): SignInTestStep[] {
  const cfg = effectiveDirectory(rt, world);
  const source = (cfg.url ?? "").toLowerCase();
  const out: SignInTestStep[] = [];
  const unreachable = source.includes("unreachable");
  const timeout = source.includes("timeout");
  if (unreachable || timeout) {
    out.push({
      step: "reachable",
      passed: false,
      reason: unreachable ? "unreachable" : "timeout",
    });
    return out;
  }
  let sum = 0;
  for (const ch of source) sum = (sum * 31 + ch.charCodeAt(0)) % 997;
  out.push({ step: "reachable", passed: true, ms: 140 + (sum % 220) });
  const certificateEnd = cfg.saml?.validTo ?? CERTIFICATE.validTo;
  if (source.includes("expired") || daysUntil(certificateEnd) < 0) {
    out.push({
      step: "certificate",
      passed: false,
      validTo: addDays(LOCAL_TODAY, -5),
      daysLeft: -5,
      reason: "expired",
    });
    return out;
  }
  const daysLeft = daysUntil(certificateEnd);
  out.push({
    step: "certificate",
    passed: daysLeft >= 14,
    validTo: certificateEnd,
    daysLeft,
    ...(daysLeft < 14 ? { reason: "expires_soon" as const } : {}),
  });
  if (daysLeft < 14) return out;
  const sent = new Set(cfg.attributes.filter((a) => a.attribute !== "").map((a) => a.field));
  const missing = TEST_FIELDS.filter((f) => !f.optional && !sent.has(f.field)).map((f) => f.field);
  const shape = (field: DirectoryField) =>
    field === "email"
      ? "email"
      : field === "unique_id"
        ? "opaque_id"
        : field === "groups"
          ? `list:${Math.max(1, cfg.groups.length)}`
          : "text";
  out.push({
    step: "attributes",
    passed: missing.length === 0,
    sample: cfg.attributes
      .filter((a) => a.attribute !== "")
      .map((a) => ({ field: a.field, attribute: a.attribute, shape: shape(a.field) })),
    missing,
  });
  if (missing.length) return out;
  const mapped = cfg.groups.map((g) => ({ group: g.group, role: g.role }));
  out.push({
    step: "groups",
    passed: mapped.length > 0,
    mapped,
    // The directory also sends a group nobody mapped: it gives no role.
    unmapped: [`${world.def.directory.groupPrefix}-All-Staff`],
    ...(mapped.length ? {} : { reason: "no_group_gives_a_role" as const }),
  });
  return out;
}

/* ───────────────────────────── domains and the connection ───────────────────────────── */

/** The domains the connection covers: the sample's own (verified), until an administrator changes the list. */
export function domainsOf(rt: FixtureRuntime, world: World): StoredDomain[] {
  return (
    opsOf(rt).domains ??
    world.def.access.emailDomains.map((domain) => ({
      domain,
      status: "verified" as const,
      verifiedAt: Date.parse(`${CERTIFICATE.validFrom}T08:00:00Z`),
    }))
  );
}

const recordFor = (domain: string) => ({
  type: "TXT" as const,
  name: `_academorix-challenge.${domain}`,
  value: `academorix-verify=${sha256Hex(new TextEncoder().encode(`domain:${domain}`)).slice(0, 24)}`,
});

const viewOfDomain = (d: StoredDomain): DirectoryDomain => ({
  domain: d.domain,
  status: d.status,
  record: d.status === "pending" ? recordFor(d.domain) : null,
  verifiedAt: d.verifiedAt === null ? null : iso(d.verifiedAt),
});

/** SCIM now: what an administrator set, else the sample's own (on, a token ending 4F7Q). */
export const scimOf = (rt: FixtureRuntime): StoredScim =>
  opsOf(rt).scim ?? { on: true, tokenEnding: "4F7Q", madeAt: null, made: 0 };

function connection(caller: Caller, rt: FixtureRuntime): DirectoryConnection {
  const { world, official } = caller;
  const admin = adminOf(rt);
  const cfg = effectiveDirectory(rt, world);
  const steps = signInSteps(rt, world);
  const test: SignInTestRun | null = admin.signInTest
    ? {
        passed: steps.every((s) => s.passed) && steps.length === 4,
        at: world.at(admin.signInTest.at),
        by: world.officialRef(admin.signInTest.by),
        steps,
      }
    : null;
  const own = world.authority.hosts.officials;
  const certificateEnd = cfg.saml?.validTo ?? CERTIFICATE.validTo;
  const rows: DirectoryGroupRow[] = cfg.grants.map((g) => {
    const known = cfg.groups.find((x) => x.group === g.group);
    return {
      group: g.group,
      role: g.role,
      reach: g.reach,
      people: known?.people ?? 0,
      twoAdministrators: SENSITIVE.includes(g.role),
    };
  });
  return {
    revision: revisionOf(rt.state, `directory:${world.authority.id}`),
    status: test && !test.passed ? "failing" : "configured",
    protocol: cfg.protocol,
    label: cfg.label,
    saml: cfg.saml
      ? {
          entityId: cfg.saml.entityId,
          signInUrl: cfg.saml.signInUrl,
          certificate: {
            subject: `CN=${world.def.directory.host}`,
            fingerprintEnding: cfg.saml.fingerprintEnding,
            validTo: certificateEnd,
            daysLeft: daysUntil(certificateEnd),
          },
        }
      : null,
    oidc: cfg.oidc
      ? {
          issuer: cfg.oidc.issuer,
          clientId: cfg.oidc.clientId,
          clientSecretSet: cfg.oidc.secretSet,
        }
      : null,
    serviceProvider: {
      entityId: `https://${own}/sso/${cfg.protocol}`,
      acsUrl: `https://${own}/sso/${cfg.protocol}/acs`,
      metadataUrl: `https://${own}/sso/${cfg.protocol}/metadata`,
    },
    attributeMap: cfg.attributeMap,
    jit: cfg.jit,
    groupToRole: rows,
    domains: domainsOf(rt, world).map(viewOfDomain),
    lastTest: test,
    options: {
      protocols: ["saml", "oidc"],
      fields: FIELDS,
      roles: ROLES,
      maxGroups: MAX_GROUPS,
    },
    can: { manage: official.can.manageSettings },
  };
}

/* ───────────────────────────────── provisioning ───────────────────────────────── */

const BASELINE_ERROR: ProvisioningError = {
  at: "",
  reason: "no_group",
  subject: "•••• 4b9e",
};

function status(caller: Caller, rt: FixtureRuntime): ProvisioningStatus {
  const { world } = caller;
  const ops = opsOf(rt);
  const now = rt.now();
  const runs = ops.provisioningRuns;
  const last = runs[runs.length - 1];
  const people = groupsOf(world).reduce((n, g) => n + g.people, 0);
  const base = {
    on: scimOf(rt).on,
    everyMinutes: 40,
    people,
    errors: [{ ...BASELINE_ERROR, at: world.at("2026-11-13T09:12:00") }],
  };
  if (last && now < last.at + SYNC_MS)
    return {
      ...base,
      state: "running",
      lastSyncAt:
        runs.length > 1
          ? iso(runs[runs.length - 2]!.at + SYNC_MS)
          : world.at("2026-11-14T16:30:00"),
      last:
        runs.length > 1
          ? lastOf(rt, caller, runs.length - 2)
          : { joiners: 1, leavers: 1, changed: 1, errors: 1, skipped: skippedNow(rt, caller) },
      startedAt: iso(last.at),
      retryAfterSeconds: Math.max(1, Math.ceil((last.at + SYNC_MS - now) / 1000 / 2)),
    };
  if (last)
    return {
      ...base,
      state: "idle",
      lastSyncAt: iso(last.at + SYNC_MS),
      last: lastOf(rt, caller, runs.length - 1),
    };
  return {
    ...base,
    state: "idle",
    lastSyncAt: world.at("2026-11-14T16:30:00"),
    last: { joiners: 1, leavers: 1, changed: 1, errors: 1, skipped: skippedNow(rt, caller) },
  };
}

/**
 * What the provider asks of the sample's members on every sync: a group change for each
 * administrator, a re-activation for each suspended member and, once, a department change for an
 * ordinary member. `directory-rules.ts` decides each: an administrator is never changed and a
 * suspension is never lifted.
 */
function pushes(rt: FixtureRuntime, world: World, index: number): DirectoryPush[] {
  const out: DirectoryPush[] = [];
  for (const o of world.officials) {
    const facts = { id: o.id, admin: isAdministrator(rt, o), suspended: isSuspended(rt, o.id) };
    if (facts.admin) out.push({ member: facts, change: "role" });
    else if (facts.suspended) out.push({ member: facts, change: "activate" });
    else if (index === 0 && o.role === "inspector" && !out.some((p) => p.change === "department"))
      out.push({ member: facts, change: "department" });
  }
  return out;
}

const skippedNow = (rt: FixtureRuntime, { world }: Caller) => tally(pushes(rt, world, 0)).skipped;

/** The first sync in the demo finds the joiner with no group once more and one change; after that nothing is new. */
function lastOf(rt: FixtureRuntime, { world }: Caller, index: number) {
  const done = tally(pushes(rt, world, index));
  return index === 0
    ? { joiners: 1, leavers: 0, changed: done.applied, errors: 1, skipped: done.skipped }
    : { joiners: 0, leavers: 0, changed: 0, errors: 1, skipped: done.skipped };
}

/* ─────────────────────────────────── the calls ─────────────────────────────────── */

/** A public certificate (PEM): never a private key, and made of what a certificate is made of. */
function certificateOf(
  text: unknown,
  details: ApiFieldError[],
): { fingerprint: string; validTo: string } | null {
  const pem = String(text ?? "").trim();
  if (/PRIVATE KEY/.test(pem)) {
    details.push({
      field: "saml.certificate",
      message: "Give the public certificate only. Never a private key.",
    });
    return null;
  }
  if (
    !/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(pem) ||
    pem.length > 20_000
  ) {
    details.push({ field: "saml.certificate", message: "A public certificate in PEM form." });
    return null;
  }
  const normal = pem.replace(/\s+/g, "");
  return {
    fingerprint: sha256Hex(new TextEncoder().encode(normal)),
    // The sample certificate runs to the sample's own end date; one that says so is already past.
    validTo: /EXPIRED/i.test(pem) ? addDays(LOCAL_TODAY, -5) : CERTIFICATE.validTo,
  };
}

const httpsUrl = (v: unknown) => /^https:\/\/[^\s/]+\.[^\s/]+\S*$/i.test(String(v ?? "").trim());
const short = (v: unknown, max: number) => {
  const t = String(v ?? "").trim();
  return t.length > 0 && t.length <= max ? t : null;
};

export function directoryFixture(rt: FixtureRuntime): DirectoryApi {
  return {
    getDirectoryConnection: () =>
      rt.read("getDirectoryConnection", () => connection(manager(rt), rt)),

    saveDirectoryConnection: ({ idempotencyKey, revision, ...input }) =>
      rt.write("saveDirectoryConnection", idempotencyKey, () => {
        const caller = manager(rt);
        const { world } = caller;
        const record = `directory:${world.authority.id}`;
        checkRevision(rt.state, record, revision);
        const details: ApiFieldError[] = [];
        if (input.protocol !== "saml" && input.protocol !== "oidc")
          details.push({ field: "protocol", message: "SAML or OpenID Connect." });
        const label = short(input.label, 60);
        if (!label) details.push({ field: "label", message: "Name it in 60 characters or fewer." });
        let saml: StoredDirectory["saml"] = null;
        let oidc: StoredDirectory["oidc"] = null;
        if (input.protocol === "saml") {
          if (input.oidc !== undefined)
            details.push({ field: "oidc", message: "Not for a SAML connection." });
          const entityId = short(input.saml?.entityId, 300);
          if (!entityId)
            details.push({ field: "saml.entityId", message: "The provider's entity id." });
          if (!httpsUrl(input.saml?.signInUrl))
            details.push({ field: "saml.signInUrl", message: "An https address." });
          // Left out, the saved certificate stays (the sample's own counts as saved).
          const before = effectiveDirectory(rt, world);
          const keep =
            input.saml?.certificate === undefined && before.saml
              ? {
                  fingerprint:
                    before.saved?.saml?.fingerprint ??
                    CERTIFICATE.ending.replace(/:/g, "").toLowerCase(),
                  validTo: before.saml.validTo,
                }
              : null;
          const cert = keep ?? certificateOf(input.saml?.certificate, details);
          if (entityId && cert && httpsUrl(input.saml?.signInUrl))
            saml = {
              entityId,
              signInUrl: String(input.saml!.signInUrl).trim(),
              fingerprint: cert.fingerprint,
              validTo: cert.validTo,
            };
        } else if (input.protocol === "oidc") {
          if (input.saml !== undefined)
            details.push({ field: "saml", message: "Not for an OpenID Connect connection." });
          if (!httpsUrl(input.oidc?.issuer))
            details.push({ field: "oidc.issuer", message: "An https address." });
          const clientId = short(input.oidc?.clientId, 200);
          if (!clientId) details.push({ field: "oidc.clientId", message: "The client id." });
          const before = effectiveDirectory(rt, world).oidc;
          const given = input.oidc?.clientSecret;
          // The secret is write-only: kept server side, never read back. The first save needs one.
          if (given !== undefined && !short(given, 500))
            details.push({ field: "oidc.clientSecret", message: "The client secret." });
          if (given === undefined && !before?.secretSet)
            details.push({ field: "oidc.clientSecret", message: "Give the client secret." });
          if (clientId && httpsUrl(input.oidc?.issuer))
            oidc = {
              issuer: String(input.oidc!.issuer).trim(),
              clientId,
              secretSet: given !== undefined || before?.secretSet === true,
            };
        }
        const map: Partial<DirectoryAttributeMap> = {};
        const sent = (input.attributeMap ?? {}) as unknown as Partial<Record<string, unknown>>;
        for (const f of FIELDS) {
          const attribute = String(sent[f.field] ?? "").trim();
          if (!attribute || attribute.length > 80) {
            details.push({
              field: "attributeMap",
              message: `Name the attribute that carries ${f.field} (80 characters at most).`,
            });
          } else if (NEVER_ASKED.test(attribute)) {
            details.push({
              field: "attributeMap",
              message:
                "Oversight never asks the provider for an identity number, a phone number or a photo.",
            });
          } else map[f.field] = attribute;
        }
        for (const key of Object.keys(sent))
          if (!FIELDS.some((f) => f.field === key) || NEVER_ASKED.test(key))
            details.push({
              field: "attributeMap",
              message:
                "Oversight reads email, name and groups only, never an identity number, a phone number or a photo.",
            });
        const groups: DirectoryGroupMapping[] = Array.isArray(input.groupToRole)
          ? input.groupToRole
          : [];
        if (groups.length > MAX_GROUPS)
          details.push({ field: "groupToRole", message: "Too many groups." });
        const offices = new Set(Object.values(world.officeOf).map((o) => o.id));
        const areas = new Set(world.profile.areas.map((a) => a.id));
        const seen = new Set<string>();
        groups.forEach((g, i) => {
          const name = String(g.group ?? "").trim();
          if (!name || name.length > 100 || seen.has(name))
            details.push({ field: `groupToRole[${i}].group`, message: "A different group name." });
          seen.add(name);
          if (!ROLES.includes(g.role))
            details.push({ field: `groupToRole[${i}].role`, message: "Choose a role." });
          // A group gives a role and a reach, never administration: single sign-on makes no administrator.
          if ((g as { admin?: unknown }).admin !== undefined)
            details.push({
              field: `groupToRole[${i}].admin`,
              message: "Single sign-on never makes an administrator.",
            });
          const r = g.reach;
          const reachOk =
            r &&
            typeof r === "object" &&
            typeof r.allReach === "boolean" &&
            Array.isArray(r.officeIds) &&
            Array.isArray(r.areaIds) &&
            (r.allReach
              ? !r.officeIds.length && !r.areaIds.length
              : r.officeIds.length + r.areaIds.length > 0) &&
            r.officeIds.every((id) => offices.has(id)) &&
            r.areaIds.every((id) => areas.has(id)) &&
            (r.sports == null ||
              (Array.isArray(r.sports) && r.sports.every((x) => NAMED_SPORT_KEYS.includes(x))));
          if (!reachOk)
            details.push({
              field: `groupToRole[${i}].reach`,
              message: "The whole authority, or offices and areas of this authority.",
            });
        });
        if (details.length) throw invalid(details);
        opsOf(rt).directory = {
          protocol: input.protocol,
          label: label!,
          saml,
          oidc,
          attributeMap: map as DirectoryAttributeMap,
          jit: input.jit === true,
          groupToRole: groups.map((g) => ({
            group: g.group.trim(),
            role: g.role,
            reach: {
              allReach: g.reach.allReach,
              officeIds: [...g.reach.officeIds],
              areaIds: [...g.reach.areaIds],
              sports: g.reach.sports ? [...g.reach.sports] : null,
            },
          })),
          savedAt: rt.now(),
          savedBy: caller.official.key,
        };
        bumpRevision(rt.state, record);
        // A new connection has not been tested yet.
        adminOf(rt).signInTest = null;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "saved_directory_connection", params: { protocol: input.protocol } },
          academy: "all",
        });
        return connection(caller, rt);
      }),

    changeDirectoryDomain: ({ action, domain, idempotencyKey }) =>
      rt.write("changeDirectoryDomain", idempotencyKey, () => {
        const caller = manager(rt);
        const { world } = caller;
        const name = String(domain ?? "")
          .trim()
          .toLowerCase();
        if (!["add", "verify", "remove"].includes(action))
          throw invalid([{ field: "action", message: "Add, verify or remove." }]);
        if (!DOMAIN.test(name)) throw invalid([{ field: "domain", message: "A domain name." }]);
        const list = [...domainsOf(rt, world)];
        const at = list.findIndex((d) => d.domain === name);
        if (action === "add") {
          // One domain belongs to one connection: another authority's is not ours to add.
          const taken =
            at >= 0 ||
            WORLDS.some(
              (w) =>
                w.authority.id !== world.authority.id && w.def.access.emailDomains.includes(name),
            );
          if (taken) throw refused("This domain belongs to a connection already.", "domain_taken");
          list.push({ domain: name, status: "pending", verifiedAt: null });
        } else if (at < 0) {
          throw new ApiError("not_found", "Not found.");
        } else if (action === "remove") {
          list.splice(at, 1);
        } else if (list[at]!.status === "pending") {
          // The demo finds the record for any domain but one that says it is not there.
          if (name.startsWith("unverified"))
            throw refused("The record is not there yet.", "record_not_found");
          list[at] = { ...list[at]!, status: "verified", verifiedAt: rt.now() };
        }
        opsOf(rt).domains = list;
        bumpRevision(rt.state, `directory:${world.authority.id}`);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "changed_directory_domain", params: { action } },
          academy: "all",
        });
        return connection(caller, rt);
      }),

    getProvisioningStatus: () => rt.read("getProvisioningStatus", () => status(manager(rt), rt)),

    setProvisioning: ({ enabled, idempotencyKey }) =>
      rt.write("setProvisioning", idempotencyKey, () => {
        const caller = manager(rt);
        const ops = opsOf(rt);
        const before = scimOf(rt);
        if (typeof enabled !== "boolean")
          throw invalid([{ field: "enabled", message: "On or off." }]);
        let token: string | undefined;
        if (enabled) {
          // A new token every time it is switched on, shown once; only its last four characters stay.
          const made = before.made + 1;
          token = `scim_${sha256Hex(
            new TextEncoder().encode(`${caller.world.authority.id}:${made}:${rt.nowMs()}`),
          ).slice(0, 40)}`;
          ops.scim = {
            on: true,
            tokenEnding: token.slice(-4).toUpperCase(),
            madeAt: rt.now(),
            made,
          };
        } else ops.scim = { ...before, on: false };
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: enabled ? "turned_on_provisioning" : "turned_off_provisioning" },
          academy: "all",
        });
        return { status: status(caller, rt), ...(token ? { token } : {}) };
      }),

    runProvisioningSync: ({ idempotencyKey }) =>
      rt.write("runProvisioningSync", idempotencyKey, () => {
        const caller = manager(rt);
        const ops = opsOf(rt);
        const now = rt.now();
        const last = ops.provisioningRuns[ops.provisioningRuns.length - 1];
        if (last && now < last.at + SYNC_MS)
          throw new ApiError(
            "failed_precondition",
            "A sync is already running.",
            [],
            "already_running",
          );
        const index = ops.provisioningRuns.length;
        const found = lastOf(rt, caller, index);
        ops.provisioningRuns.push({
          at: now,
          by: caller.official.key,
          joiners: found.joiners,
          leavers: found.leavers,
          changed: found.changed,
          errors: found.errors,
        });
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "ran_provisioning_sync" },
          academy: "all",
        });
        return status(caller, rt);
      }),
  };
}
