import type { AccessRole } from "../contracts/access";
import type {
  DirectoryApi,
  DirectoryAttribute,
  DirectoryConnection,
  DirectoryGroupMapping,
  ProvisioningError,
  ProvisioningStatus,
  SignInTestRun,
  SignInTestStep,
} from "../contracts/directory";
import type { DirectoryField, DirectoryGroup } from "../contracts/settings";
import { ApiError, type ApiFieldError } from "../core/errors";
import { adminOf, recordAudit } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
import { attachFiles, claimFile, officialUploader } from "./files";
import { addDays } from "./reach";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import { filesOf, objectStoreOf } from "./files-data";
import { opsOf, type StoredDirectory } from "./ops-state";
import { CERTIFICATE, daysUntil, groupsOf } from "./directory-data";
import type { World } from "./world";

/*
 * DIRECTORY and PROVISIONING on sample data. Nothing is called: the directory is a rule of this
 * file. A metadata address (or file name) with `unreachable` or `timeout` in it does not answer, one
 * with `expired` has an expired certificate; otherwise the directory answers and its certificate is
 * the sample's. A provisioning sync takes eight seconds of the fixture's clock.
 */

const FIELDS: readonly { field: DirectoryField; optional: boolean }[] = [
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
const DEFAULT_ATTRIBUTES: Record<DirectoryField, string> = {
  unique_id: "NameID, persistent",
  email: "mail",
  name: "displayName",
  department: "department",
  groups: "groups",
};

const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const iso = (ms: number) => new Date(ms).toISOString();

function manager(rt: FixtureRuntime): Caller {
  const caller = rt.caller("settings");
  if (!caller.official.can.manageSettings)
    throw new ApiError("permission_denied", "Your role cannot open sign-in settings.");
  return caller;
}

const protocolOf = (world: World): "saml" | "oidc" =>
  world.profile.signInMethods[0]?.kind === "saml" ? "saml" : "oidc";

/** What the connection is now: what was saved, else the sample world's own. */
export interface EffectiveDirectory {
  protocol: "saml" | "oidc";
  url: string | null;
  file: { fileId: string; name: string } | null;
  attributes: (DirectoryAttribute & { optional: boolean })[];
  groups: DirectoryGroup[];
  saved: StoredDirectory | null;
}

export function effectiveDirectory(rt: FixtureRuntime, world: World): EffectiveDirectory {
  const saved = opsOf(rt).directory;
  const defaults = groupsOf(world);
  if (!saved) {
    const base = protocolOf(world);
    return {
      protocol: base,
      url: `${world.def.directory.host}/${base}/metadata`,
      file: null,
      attributes: FIELDS.map((f) => ({
        field: f.field,
        attribute: DEFAULT_ATTRIBUTES[f.field],
        optional: f.optional,
      })),
      groups: defaults,
      saved: null,
    };
  }
  const file = saved.metadataFileId
    ? { fileId: saved.metadataFileId, name: nameOfFile(rt, saved.metadataFileId) }
    : null;
  return {
    protocol: saved.protocol,
    url: saved.metadataUrl,
    file,
    attributes: FIELDS.map((f) => ({
      field: f.field,
      attribute: saved.attributeMapping[f.field] ?? "",
      optional: f.optional,
    })).filter((a) => a.attribute !== "" || !a.optional),
    groups: saved.groupToRole.map((g) => {
      const known = defaults.find((d) => d.group === g.group);
      return {
        group: g.group,
        role: g.role as AccessRole,
        reach: reachOf(g.reach),
        people: known?.people ?? 0,
        twoAdministrators: SENSITIVE.includes(g.role as AccessRole),
      };
    }),
    saved,
  };
}

const nameOfFile = (rt: FixtureRuntime, id: string): string => {
  return filesOf(rt).files[id]?.name ?? "metadata.xml";
};

const reachOf = (text: string): DirectoryGroup["reach"] => {
  const [kind, id] = text.split(":");
  if (kind === "office" && id) return { kind: "office", officeId: id };
  if (kind === "area" && id) return { kind: "area", areaId: id };
  return { kind: "all" };
};
const reachText = (r: DirectoryGroup["reach"]): string =>
  r.kind === "all" ? "all" : r.kind === "office" ? `office:${r.officeId}` : `area:${r.areaId}`;

/** The test, as typed steps. Stops at the first step that fails. */
export function signInSteps(rt: FixtureRuntime, world: World): SignInTestStep[] {
  const cfg = effectiveDirectory(rt, world);
  const source = (cfg.url ?? cfg.file?.name ?? "").toLowerCase();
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
  if (source.includes("expired")) {
    out.push({
      step: "certificate",
      passed: false,
      validTo: addDays(LOCAL_TODAY, -5),
      daysLeft: -5,
      reason: "expired",
    });
    return out;
  }
  const daysLeft = daysUntil(CERTIFICATE.validTo);
  out.push({
    step: "certificate",
    passed: daysLeft >= 14,
    validTo: CERTIFICATE.validTo,
    daysLeft,
    ...(daysLeft < 14 ? { reason: "expires_soon" as const } : {}),
  });
  if (daysLeft < 14) return out;
  const sent = new Set(cfg.attributes.filter((a) => a.attribute !== "").map((a) => a.field));
  const missing = FIELDS.filter((f) => !f.optional && !sent.has(f.field)).map((f) => f.field);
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
  const host = world.def.directory.host;
  return {
    revision: revisionOf(rt.state, `directory:${world.authority.id}`),
    status: test && !test.passed ? "failing" : "configured",
    protocol: cfg.protocol,
    metadata: {
      url: cfg.url,
      file: cfg.file,
      readAt: world.at(cfg.saved ? iso2local(cfg.saved.savedAt) : "2026-11-14T16:02:00"),
      entityId: `${host}/idp`,
      signInUrl: `${host}/${cfg.protocol === "saml" ? "saml" : "oidc"}/sso`,
    },
    certificate: {
      subject: `CN=${host}`,
      fingerprintEnding: CERTIFICATE.ending,
      validTo: CERTIFICATE.validTo,
      daysLeft: daysUntil(CERTIFICATE.validTo),
    },
    attributeMapping: cfg.attributes,
    groupToRole: cfg.groups,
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

/** A clock instant as the sample world's local instant (`world.at` takes local time). */
const iso2local = (ms: number) => new Date(ms).toISOString().slice(0, 19);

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
    on: true,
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
          ? lastOf(runs.length - 2)
          : { joiners: 1, leavers: 1, changed: 1, errors: 1 },
      startedAt: iso(last.at),
      retryAfterSeconds: Math.max(1, Math.ceil((last.at + SYNC_MS - now) / 1000 / 2)),
    };
  if (last)
    return {
      ...base,
      state: "idle",
      lastSyncAt: iso(last.at + SYNC_MS),
      last: lastOf(runs.length - 1),
    };
  return {
    ...base,
    state: "idle",
    lastSyncAt: world.at("2026-11-14T16:30:00"),
    last: { joiners: 1, leavers: 1, changed: 1, errors: 1 },
  };
}

/** The first sync in the demo finds the joiner with no group once more and one change; after that nothing is new. */
const lastOf = (index: number) =>
  index === 0
    ? { joiners: 1, leavers: 0, changed: 1, errors: 1 }
    : { joiners: 0, leavers: 0, changed: 0, errors: 1 };

/* ─────────────────────────────────── the calls ─────────────────────────────────── */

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
        const hasUrl = input.metadataUrl !== undefined && input.metadataUrl !== "";
        const hasFile = input.metadataFileId !== undefined && input.metadataFileId !== "";
        if (hasUrl === hasFile) {
          const message =
            "Give the metadata address or the metadata file, not both and not neither.";
          details.push({ field: hasUrl ? "metadataUrl" : "metadataFileId", message });
        } else if (hasUrl && !/^https:\/\/[^\s/]+\.[^\s/]+\S*$/i.test(input.metadataUrl!.trim()))
          details.push({ field: "metadataUrl", message: "An https address." });
        const mapping: Record<string, string> = {};
        const attrs = Array.isArray(input.attributeMapping) ? input.attributeMapping : [];
        for (const a of attrs) {
          const attribute = String(a.attribute ?? "").trim();
          if (!FIELDS.some((f) => f.field === a.field) || !attribute || attribute.length > 80) {
            details.push({
              field: "attributeMapping",
              message: "Name each attribute (80 characters at most).",
            });
            continue;
          }
          if (NEVER_ASKED.test(attribute) || NEVER_ASKED.test(a.field)) {
            details.push({
              field: "attributeMapping",
              message:
                "Oversight never asks the directory for an identity number, a phone number or a photo.",
            });
            continue;
          }
          mapping[a.field] = attribute;
        }
        for (const f of FIELDS)
          if (
            !f.optional &&
            !mapping[f.field] &&
            !details.some((d) => d.field === "attributeMapping")
          )
            details.push({ field: "attributeMapping", message: `Map the ${f.field} field.` });
        const groups: DirectoryGroupMapping[] = Array.isArray(input.groupToRole)
          ? input.groupToRole
          : [];
        if (groups.length > MAX_GROUPS)
          details.push({ field: "groupToRole", message: "Too many groups." });
        const offices = new Set(Object.values(world.officeOf).map((o) => o.id));
        const areas = new Set(Object.values(world.areaOf).map((a) => a.id));
        const seen = new Set<string>();
        groups.forEach((g, i) => {
          const name = String(g.group ?? "").trim();
          if (!name || name.length > 100 || seen.has(name))
            details.push({ field: `groupToRole[${i}].group`, message: "A different group name." });
          seen.add(name);
          if (!ROLES.includes(g.role))
            details.push({ field: `groupToRole[${i}].role`, message: "Choose a role." });
          const r = g.reach ?? { kind: "all" };
          if (
            r.kind !== "all" &&
            !(r.kind === "office" && offices.has(r.officeId)) &&
            !(r.kind === "area" && areas.has(r.areaId))
          )
            details.push({
              field: `groupToRole[${i}].reach`,
              message: "An office or an area of this authority.",
            });
        });
        if (details.length) throw invalid(details);
        let fileId: string | null = null;
        if (hasFile) {
          const f = claimFile(
            rt,
            input.metadataFileId,
            officialUploader(caller),
            ["directory_metadata"],
            "metadataFileId",
          );
          fileId = f.id;
          // The file is read for real: it has to be a metadata document.
          const bytes = objectStoreOf(rt).bytesOf(f.id);
          const text = bytes ? new TextDecoder().decode(bytes) : "";
          if (
            bytes &&
            !/<\s*(\w+:)?(EntityDescriptor|EntitiesDescriptor)\b/.test(text) &&
            input.protocol === "saml"
          )
            throw invalid([
              { field: "metadataFileId", message: "This is not a SAML metadata file." },
            ]);
        }
        const previous = opsOf(rt).directory?.metadataFileId ?? null;
        opsOf(rt).directory = {
          protocol: input.protocol,
          metadataUrl: hasUrl ? input.metadataUrl!.trim() : null,
          metadataFileId: fileId,
          attributeMapping: mapping,
          groupToRole: groups.map((g) => ({
            group: g.group.trim(),
            role: g.role,
            reach: reachText(g.reach ?? { kind: "all" }),
          })),
          savedAt: rt.now(),
          savedBy: caller.official.key,
        };
        if (fileId) attachFiles(rt, `directory:${world.authority.id}`, [fileId]);
        else if (previous) attachFiles(rt, `directory:${world.authority.id}`, []);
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

    getProvisioningStatus: () => rt.read("getProvisioningStatus", () => status(manager(rt), rt)),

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
        const found = lastOf(index);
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
