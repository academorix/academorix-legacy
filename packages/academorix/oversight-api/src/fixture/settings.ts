import type { LngLat, OfficialRef, TextRef } from "../contracts/common";
import type {
  BoundariesView,
  BoundaryFileCheck,
  BoundarySet,
  BrandLogoFile,
  BrandLogoSlot,
  BrandSettings,
  BrandValues,
  Connection,
  ConnectionCheck,
  ConnectionDetail,
  ConnectionKind,
  ConnectionsView,
  DirectoryGroup,
  PlanningZone,
  SettingsApi,
  SignInPolicy,
  SignInSettings,
  SignInTest,
} from "../contracts/settings";
import { BRAND_LOGO_EXTENSIONS, BRAND_LOGO_MAX_BYTES } from "../contracts/settings";
import { ApiError, type ApiFieldError } from "../core/errors";
import { adminOf, recordAudit, type StoredBoundarySet, type StoredBrand } from "./admin-state";
import { objectStoreOf } from "./files-data";
import { attachFiles, claimFile, officialUploader } from "./files";
import {
  BASE_ACADEMIES,
  LEAF_OFFICE,
  LOCAL_NOW,
  LOCAL_TODAY,
  LOCAL_WORKED_OUT_AT,
  OFFICES,
  type AcademyKey,
  type LeafSlot,
  type OfficeSlot,
} from "./base";
import { figuresOf } from "./figures";
import { addDays, notFound } from "./reach";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import type { World } from "./world";

/*
 * SETTINGS domain on sample data (boards CcSsoSetup, CcBrandSetup, CcConnections, CcGisImport).
 *
 * What the fixture stands in for, because the demo has no backend and no device access:
 * - single sign-on: no directory is contacted; the connection, the certificate, the groups and
 *   the sync are the board's sample, and a "test sign-in" answers the board's result;
 * - the brand: a draft and a publish are kept in the demo state, and a published brand really
 *   becomes the authority's brand of the session; a logo file, the DNS check and the email
 *   sender are states only;
 * - connections: a retry answers "connected"; nothing is called;
 * - boundaries: a chosen file is never read. Its name and size decide what the check says (a
 *   zipped shapefile gets the board's findings), and an import draws sample outlines on the
 *   landward side of two areas.
 */

const CONNECTED_ON = "2026-09-02";
const HEX = /^#[0-9a-f]{6}$/i;
const FONTS: BrandSettings["fonts"] = ["academorix-display", "geist", "barlow"];
const MAX_MEGABYTES = 50;
const MAX_SHAPES = 5000;

const manager = (rt: FixtureRuntime): Caller => {
  const caller = rt.caller("settings");
  if (!caller.official.can.manageSettings)
    throw new ApiError("permission_denied", "Your role cannot change these settings.");
  return caller;
};
const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);
const t = (key: string, params?: TextRef["params"]): TextRef =>
  params ? { key, params } : { key };

/* ───────────────────────────── Sign-in and directory ───────────────────────────── */

const DEFAULT_POLICY: SignInPolicy = { requireSso: true, sessionHours: 12, reauthForRecords: true };
const CERTIFICATE = { validFrom: "2023-12-13", validTo: "2026-12-13", ending: "9C:41:7E" } as const;

const daysUntil = (day: string) =>
  Math.round(
    (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${LOCAL_TODAY}T00:00:00Z`)) / 86_400_000,
  );

/** A work address made from a person's name: the sample world has no real mailbox. */
function emailOf(world: World, name: string): string {
  const words = name
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => !/^(dr|mr|ms|mrs)\.?$/.test(w));
  return `${words.join(".")}@${world.def.access.emailDomains[0]}`;
}

/** An office's name as one word of a directory group ("Northern office" gives "Northern"). */
const groupWord = (world: World, slot: OfficeSlot) =>
  world.officeOf[slot].name.en.replace(/\s+office$/i, "").replace(/\s+/g, "");

function groupsOf(world: World): DirectoryGroup[] {
  const p = world.def.directory.groupPrefix;
  const all = { kind: "all" } as const;
  const office = (slot: OfficeSlot) =>
    ({ kind: "office", officeId: world.officeOf[slot].id }) as const;
  const g = (
    group: string,
    role: DirectoryGroup["role"],
    reach: DirectoryGroup["reach"],
    people: number,
    twoAdministrators = false,
  ): DirectoryGroup => ({ group: `${p}-${group}`, role, reach, people, twoAdministrators });
  return [
    g("Chair", "chairman", all, 1),
    g("Licensing-Heads", "head_of_licensing", all, 1),
    g("Approvers", "approver", all, 2, true),
    g(`Inspectors-${groupWord(world, "b")}`, "inspector", office("b"), 1),
    g(`Inspectors-${groupWord(world, "c")}`, "inspector", office("c"), 1),
    g(`Inspectors-${groupWord(world, "a")}`, "inspector", office("a"), 0),
    g("Reviewers", "reviewer", all, 2),
    g(
      `Reviewers-${world.areaOf.c1.name.en.replace(/\s+/g, "")}`,
      "reviewer",
      { kind: "area", areaId: world.areaOf.c1.id },
      1,
    ),
    g("Safeguarding", "safeguarding_lead", all, 1, true),
    g("Analysts", "analyst", all, 1),
    g("CallCentre", "call_centre", all, 1),
    g("Audit", "auditor", all, 1, true),
  ];
}

function testOf(world: World, at: string, by: OfficialRef): SignInTest {
  const me = world.official("licensing");
  const p = world.def.directory.groupPrefix;
  return {
    passed: true,
    at: world.at(at),
    by,
    checks: [
      { check: "signature", passed: true },
      { check: "audience", passed: true },
      { check: "clock", passed: true },
      { check: "second_factor", passed: true },
    ],
    received: [
      { field: "unique_id", values: ["•••• 4b9e"] },
      { field: "email", values: [emailOf(world, me.name.en)] },
      { field: "name", values: [me.name.en] },
      { field: "department", values: ["Licensing"] },
      { field: "groups", values: [`${p}-Licensing-Heads`, `${p}-Approvers`] },
    ],
    gets: { roles: ["head_of_licensing", "approver"], reach: "all" },
  };
}

function signIn(caller: Caller, rt: FixtureRuntime): SignInSettings {
  const { world, official } = caller;
  const admin = adminOf(rt);
  const host = world.def.directory.host;
  const own = world.authority.hosts.officials;
  const protocol = world.profile.signInMethods[0]?.kind === "saml" ? "saml" : "oidc";
  const base = protocol === "saml" ? "saml" : "oidc";
  const licensing = world.officialRef("licensing");
  const chair = world.officialRef("chair");
  const lastTest = admin.signInTest
    ? testOf(world, admin.signInTest.at, world.officialRef(admin.signInTest.by))
    : testOf(world, "2026-11-14T16:05:00", licensing);
  const me = world.official("licensing");
  const demoChanges = admin.auditLog
    .filter((l) => l.what.key === "saved_sign_in_policy" || l.what.key === "tested_sign_in")
    .map((l) => ({ at: world.at(l.at), by: world.officialRef(l.actor), what: l.what }))
    .reverse();
  return {
    revision: revisionOf(rt.state, `signin:${world.authority.id}`),
    steps: [
      { step: "connection", state: "done" },
      { step: "service", state: "done" },
      { step: "attributes", state: "done" },
      { step: "test", state: "done" },
      // The policy was saved in the demo, or still waits for its first save.
      { step: "policy", state: admin.signInPolicy ? "done" : "to_finish" },
    ],
    connection: {
      provider: world.def.directory.provider,
      protocol,
      connectedOn: CONNECTED_ON,
      metadataUrl: `${host}/${base}/metadata`,
      metadataReadAt: world.at("2026-11-14T16:02:00"),
      refreshHours: 24,
      entityId: `${host}/idp`,
      signInUrl: `${host}/${base}/sso`,
    },
    service: {
      entityId: `${own}/sso/${base}`,
      replyUrl: `${own}/sso/${base}/acs`,
      signOutUrl: `${own}/sso/${base}/slo`,
    },
    certificate: {
      subject: `CN=${host}`,
      fingerprintEnding: CERTIFICATE.ending,
      validFrom: CERTIFICATE.validFrom,
      validTo: CERTIFICATE.validTo,
      daysLeft: daysUntil(CERTIFICATE.validTo),
      nextInMetadata: false,
    },
    attributes: [
      {
        field: "unique_id",
        attribute: "NameID, persistent",
        optional: false,
        lastTest: "•••• 4b9e",
      },
      { field: "email", attribute: "mail", optional: false, lastTest: emailOf(world, me.name.en) },
      { field: "name", attribute: "displayName", optional: false, lastTest: me.name.en },
      { field: "department", attribute: "department", optional: true, lastTest: "Licensing" },
      { field: "groups", attribute: "groups", optional: false, lastTest: "2" },
    ],
    test: lastTest,
    policy: admin.signInPolicy ?? DEFAULT_POLICY,
    domains: world.def.access.emailDomains,
    outside: { people: 1, maxDays: 90 },
    groups: groupsOf(world),
    provisioning: {
      on: true,
      lastSyncAt: world.at("2026-11-14T16:30:00"),
      everyMinutes: 40,
      joinersThisWeek: 1,
      leaversThisWeek: 1,
      address: `${own}/scim/v2`,
      token: { ending: "4F7Q", madeOn: CONNECTED_ON, by: licensing, endsOn: "2027-09-02" },
      events: [
        { at: world.at("2026-11-13T09:12:00"), kind: "joiner", detail: t("joiner_no_group") },
        {
          at: world.at("2026-11-12T17:40:00"),
          kind: "leaver",
          detail: t("leaver_access_ended", { officeId: world.officeOf.a.id, sessions: 1 }),
        },
        {
          at: world.at("2026-11-11T08:05:00"),
          kind: "changed",
          detail: t("department_changed", { officeId: world.officeOf.c.id }),
        },
      ],
    },
    breakGlass: [
      {
        id: "bg_1",
        address: `breakglass-1@${own}`,
        ready: true,
        keeper: chair,
        lastUsedAt: world.at("2026-09-02T11:20:00"),
      },
      {
        id: "bg_2",
        address: `breakglass-2@${own}`,
        ready: true,
        keeper: world.officialRef("auditor"),
        lastUsedAt: null,
      },
    ],
    changes: [
      ...demoChanges,
      { at: world.at("2026-11-14T16:05:00"), by: licensing, what: t("tested_sign_in") },
      {
        at: world.at("2026-11-14T15:58:00"),
        by: licensing,
        what: t("mapped_group", { areaId: world.areaOf.c1.id }),
      },
      { at: world.at("2026-11-12T17:40:00"), by: null, what: t("ended_access_leaver") },
      { at: world.at("2026-11-10T14:22:00"), by: licensing, what: t("turned_on_reauth") },
      { at: world.at("2026-09-02T11:20:00"), by: chair, what: t("tested_break_glass") },
      { at: world.at("2026-09-02T10:48:00"), by: licensing, what: t("connected_directory") },
    ],
    can: { manage: official.can.manageSettings },
  };
}

/* ───────────────────────────────────── Brand ───────────────────────────────────── */

function defaultBrand(world: World): BrandValues {
  // The sample authority's own brand, whatever the demo published since.
  const brand = world.def.authority.brand;
  return {
    colour: brand.colour,
    headingFont: brand.headingFont,
    markInitials: brand.markInitials,
    letterhead: {
      address: world.def.letterheadAddress,
      contact: `${world.def.contact.phone} · ${world.def.access.emailDomains[0]}`,
    },
    onRegister: true,
    onPortal: true,
  };
}

const BRAND_FIELDS = [
  (b: BrandValues) => b.colour.toLowerCase(),
  (b: BrandValues) => b.headingFont,
  (b: BrandValues) => b.markInitials,
  (b: BrandValues) => b.letterhead.address,
  (b: BrandValues) => b.letterhead.contact,
  (b: BrandValues) => b.onRegister,
  (b: BrandValues) => b.onPortal,
] as const;

const logosOf = (b: BrandValues | null) => JSON.stringify(b?.logo ?? {});

/** The fields of the draft that differ from what is published; the logo files count as one. */
const brandChanges = (draft: BrandValues, published: BrandValues | null) =>
  BRAND_FIELDS.filter((f) => published === null || f(draft) !== f(published)).length +
  (logosOf(draft) !== logosOf(published) ? 1 : 0);

function brandOf(rt: FixtureRuntime, world: World): StoredBrand {
  const admin = adminOf(rt);
  const id = world.authority.id;
  admin.brands[id] ??= { draft: null, published: null, versions: [] };
  return admin.brands[id];
}

function brand(caller: Caller, rt: FixtureRuntime): BrandSettings {
  const { world, official } = caller;
  const admin = adminOf(rt);
  const stored = brandOf(rt, world);
  // Before the first publish of the demo, what is published is the sample authority's own brand,
  // unless the demo shows the authority before it published one.
  const published =
    stored.published ?? (world.authority.brand.published ? defaultBrand(world) : null);
  const draft = stored.draft ?? published ?? defaultBrand(world);
  const domain = world.def.access.emailDomains[0]!;
  const seeded =
    world.authority.brand.published || stored.versions.length
      ? [
          {
            version: 1,
            publishedAt: world.at(`${CONNECTED_ON}T10:48:00`),
            by: world.officialRef("licensing"),
            colour: world.def.authority.brand.colour,
          },
        ]
      : [];
  const made = stored.versions.map((v) => ({
    version: v.version,
    publishedAt: world.at(v.at),
    by: world.officialRef(v.by),
    colour: v.colour,
  }));
  return {
    revision: revisionOf(rt.state, `brand:${world.authority.id}`),
    published,
    draft,
    changes: brandChanges(draft, published),
    fonts: FONTS,
    address: {
      host: world.authority.hosts.officials,
      current: "oversight.academorix.com",
      steps: [
        { step: "added", state: "done" },
        { step: "dns", state: "current" },
        { step: "certificate", state: "upcoming" },
        { step: "live", state: "upcoming" },
      ],
      records: [
        {
          type: "TXT",
          name: "_academorix.oversight",
          value: "academorix-verify=k7q2m9",
          found: true,
        },
        { type: "CNAME", name: "oversight", value: "me1.oversight.academorix.com", found: false },
      ],
      checkedAt: world.at(admin.brandAddressCheckedAt ?? "2026-11-14T16:30:00"),
    },
    sender: {
      replyTo: `oversight-help@${domain}`,
      confirmedOn: CONNECTED_ON,
      from: `oversight@mail.${domain}`,
      signed: false,
      fallback: "notifications@academorix.com",
    },
    versions: [...made.reverse(), ...(made.length ? [] : seeded)].concat(made.length ? seeded : []),
    officials: world.officials.length + 1,
    hosts: { register: world.authority.hosts.register, portal: world.authority.hosts.portal },
    can: { edit: official.can.manageSettings, publish: official.can.manageSettings },
  };
}

const LOGO_SLOTS: readonly BrandLogoSlot[] = ["light", "dark", "tab"];

/** The logo files of a draft: SVG or PNG by name, 2 MB at most, nothing else about them is kept. */
function cleanLogos(input: unknown, details: ApiFieldError[]): BrandValues["logo"] | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== "object" || Array.isArray(input)) {
    details.push({ field: "logo", message: "Logo files are expected." });
    return undefined;
  }
  const out: Partial<Record<BrandLogoSlot, BrandLogoFile>> = {};
  for (const [slot, file] of Object.entries(input as Record<string, unknown>)) {
    if (file === undefined || file === null) continue;
    const field = `logo.${slot}`;
    const { name: given, bytes, fileId } = file as Partial<BrandLogoFile>;
    const name = typeof given === "string" ? given.trim() : "";
    if (!LOGO_SLOTS.includes(slot as BrandLogoSlot))
      details.push({ field, message: "Choose the light, dark or tab version." });
    else if (!name || name.length > 80 || /[\\/]/.test(name))
      details.push({ field, message: "A file name of up to 80 characters." });
    else if (!BRAND_LOGO_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext)))
      details.push({ field, message: "A logo is an SVG or a PNG." });
    else if (!Number.isInteger(bytes) || !bytes || bytes < 1 || bytes > BRAND_LOGO_MAX_BYTES)
      details.push({ field, message: "A logo is at most 2 MB." });
    else out[slot as BrandLogoSlot] = { name, bytes, ...(fileId ? { fileId } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

const LOGO_PURPOSE = {
  light: "brand_logo_light",
  dark: "brand_logo_dark",
  tab: "brand_tab_icon",
} as const;

/** A logo sent as a `fileId` is the uploaded file: its name and size are the server's, not the caller's. */
function withClaimedLogos(rt: FixtureRuntime, caller: Caller, input: BrandValues): BrandValues {
  const logo = input.logo;
  if (!logo || typeof logo !== "object" || Array.isArray(logo)) return input;
  const out: Record<string, unknown> = {};
  for (const [slot, file] of Object.entries(logo as Record<string, BrandLogoFile | undefined>)) {
    if (file?.fileId === undefined) {
      out[slot] = file;
      continue;
    }
    const purpose = LOGO_PURPOSE[slot as BrandLogoSlot];
    if (!purpose) {
      out[slot] = file;
      continue;
    }
    const f = claimFile(rt, file.fileId, officialUploader(caller), [purpose], `logo.${slot}`);
    out[slot] = { name: f.name, bytes: f.size, fileId: f.id };
  }
  return { ...input, logo: out as BrandValues["logo"] };
}

/** The files the authority's brand (draft and published) refers to: the only ones attached. */
function syncBrandFiles(rt: FixtureRuntime, world: World): void {
  const stored = brandOf(rt, world);
  const ids = [stored.draft, stored.published].flatMap((b) =>
    Object.values(b?.logo ?? {}).flatMap((f) => (f?.fileId ? [f.fileId] : [])),
  );
  attachFiles(rt, `brand:${world.authority.id}`, ids);
}

function cleanBrand(input: BrandValues): BrandValues {
  const details: ApiFieldError[] = [];
  const colour = String(input.colour ?? "").trim();
  const initials = String(input.markInitials ?? "").trim();
  const address = String(input.letterhead?.address ?? "").trim();
  const contact = String(input.letterhead?.contact ?? "").trim();
  if (!HEX.test(colour))
    details.push({ field: "colour", message: "Enter a colour as six hex digits." });
  if (!/^\p{L}{1,3}$/u.test(initials))
    details.push({ field: "markInitials", message: "One to three letters." });
  if (!FONTS.includes(input.headingFont))
    details.push({ field: "headingFont", message: "Choose a typeface from the list." });
  if (!address || address.length > 80)
    details.push({ field: "letterhead.address", message: "Up to 80 characters." });
  if (!contact || contact.length > 80)
    details.push({ field: "letterhead.contact", message: "Up to 80 characters." });
  const logo = cleanLogos(input.logo, details);
  if (details.length) throw invalid(details);
  return {
    colour: colour.toUpperCase(),
    headingFont: input.headingFont,
    markInitials: initials.toUpperCase(),
    ...(logo ? { logo } : {}),
    letterhead: { address, contact },
    onRegister: input.onRegister === true,
    onPortal: input.onPortal === true,
  };
}

/* ─────────────────────────────────── Connections ─────────────────────────────────── */

const CONNECTIONS: readonly ConnectionKind[] = [
  "sign_in",
  "business_registry",
  "permit_register",
  "coach_register",
  "background_checks",
  "fines",
  "federation",
  "import_api",
];
const idOf = (kind: ConnectionKind) => `con_${kind}`;

function connectionOf(caller: Caller, rt: FixtureRuntime, kind: ConnectionKind): Connection {
  const { world, official } = caller;
  const acted = adminOf(rt).connections[idOf(kind)] ?? {};
  const figures = figuresOf(official.leaves);
  const words = world.def.connections[kind];
  const night = world.at(LOCAL_WORKED_OUT_AT);
  const base = { id: idOf(kind), kind, name: words.name, purpose: words.purpose };
  switch (kind) {
    case "sign_in":
      return {
        ...base,
        status: "connected",
        last: { kind: "sign_in", at: world.at("2026-11-14T16:31:00") },
      };
    case "business_registry":
      return {
        ...base,
        status: "connected",
        last: { kind: "checked", at: night, count: figures.academies },
      };
    case "permit_register":
      return {
        ...base,
        status: "connected",
        last: { kind: "checked", at: night, count: figures.licensed },
      };
    case "coach_register":
      // Tonight's check timed out; a retry in the demo answers.
      return acted.retriedAt
        ? { ...base, status: "connected", last: { kind: "checked", at: world.at(acted.retriedAt) } }
        : {
            ...base,
            status: "failed",
            last: { kind: "success", at: world.at(`${addDays(LOCAL_TODAY, -1)}T02:00:00`) },
            figuresFrom: addDays(LOCAL_TODAY, -1),
          };
    case "background_checks":
      return { ...base, status: "not_connected", last: { kind: "none" }, askedOn: acted.askedOn };
    case "fines":
      return {
        ...base,
        status: "connected",
        last: {
          kind: "reference",
          at: "2026-11-04",
          reference: `${world.def.refs.fine}-2026-11873`,
        },
      };
    case "federation":
      return { ...base, status: "connected", last: { kind: "sent", at: night } };
    case "import_api": {
      const late: AcademyKey = "volleyball";
      return {
        ...base,
        status: "connected",
        last: { kind: "file", at: world.at("2026-11-14T02:10:00"), count: 1 },
        ...(official.leaves.includes(BASE_ACADEMIES[late].leaf)
          ? { late: { academy: world.academyRef(late), days: 9 } }
          : {}),
      };
    }
  }
}

function connectionDetail(caller: Caller, rt: FixtureRuntime, id: string): ConnectionDetail {
  const kind = CONNECTIONS.find((k) => idOf(k) === id);
  if (!kind) throw notFound();
  const { world, official } = caller;
  const connection = connectionOf(caller, rt, kind);
  const figures = figuresOf(official.leaves);
  const nightly =
    kind === "business_registry" || kind === "permit_register" || kind === "coach_register";
  const night = (daysAgo: number) => world.at(`${addDays(LOCAL_TODAY, -daysAgo)}T02:00:00`);
  const total = kind === "permit_register" ? figures.licensed : figures.academies;
  const lapsed = kind === "business_registry" ? Math.min(2, figures.lapsed) : 0;
  const done = (daysAgo: number, checked: number): ConnectionCheck => ({
    at: night(daysAgo),
    checked,
    result: { valid: checked - lapsed, lapsed },
    status: "done",
  });
  const checks: ConnectionCheck[] = !nightly
    ? []
    : kind === "coach_register" && connection.status === "failed"
      ? [{ at: night(0), checked: 0, status: "no_answer" }, done(1, total), done(2, total)]
      : [
          done(0, total),
          done(1, total),
          done(2, Math.max(total - 1, 0)),
          {
            at: night(3),
            checked: 0,
            status: "no_answer",
            retriedAt: world.at(`${addDays(LOCAL_TODAY, -3)}T02:30:00`),
          },
        ];
  const inReach = (key: AcademyKey) => official.leaves.includes(BASE_ACADEMIES[key].leaf);
  const looks: { key: AcademyKey; note: TextRef }[] =
    kind === "business_registry"
      ? [
          {
            key: "trail",
            note: t("ends_with_licence", { date: BASE_ACADEMIES.trail.licence.validTo! }),
          },
          { key: "handball", note: t("applicant_not_issued") },
        ]
      : [];
  return {
    ...connection,
    connectedOn: connection.status === "not_connected" ? null : CONNECTED_ON,
    connectedBy: connection.status === "not_connected" ? null : world.officialRef("licensing"),
    agreement:
      nightly || kind === "federation" ? { reference: "DSA-2026-014", until: "2027-09-01" } : null,
    everyNightAt: nightly ? "02:00" : null,
    checks,
    needsLook: looks
      .filter((l) => inReach(l.key))
      .map((l) => ({ academy: world.academyRef(l.key), note: l.note })),
  };
}

/* ─────────────────────────────────── Boundaries ─────────────────────────────────── */

/** Where the sample outlines are drawn, and what share of a file's shapes each area gets. */
const ZONE_LEAVES: readonly { leaf: LeafSlot; share: number }[] = [
  { leaf: "b1", share: 0.62 },
  { leaf: "c1", share: 0.38 },
];
const ZONE_KM = 2.6;

const extensionOf = (fileName: string) => fileName.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";

/** The shapes a GeoJSON file holds: its features, or one for a single feature; `null` when it is not GeoJSON. */
function geojsonShapes(bytes: Uint8Array): number | null {
  try {
    const doc = JSON.parse(new TextDecoder().decode(bytes)) as {
      type?: string;
      features?: unknown;
    };
    if (doc.type === "FeatureCollection" && Array.isArray(doc.features)) return doc.features.length;
    if (doc.type === "Feature") return 1;
  } catch {
    /* not JSON */
  }
  return null;
}

function checkFile(
  world: World,
  fileName: string,
  sizeBytes: number,
  bytes?: Uint8Array | null,
): BoundaryFileCheck {
  const gis = world.def.gis;
  const ext = extensionOf(fileName);
  const base = {
    fileName,
    sizeBytes,
    readAt: world.at(LOCAL_NOW),
    projections: gis.projections,
    usualProjection: gis.usualProjection,
    nameColumns: [gis.nameColumn, "NAME", "ID"],
    otherNameColumn: gis.otherNameColumn,
  };
  const nothing = { parts: [], shapes: 0, problems: [], importable: 0 } as const;
  if (![".zip", ".geojson", ".json"].includes(ext))
    return { ...base, ...nothing, status: "rejected", rejected: "unsupported_format" };
  if (sizeBytes > MAX_MEGABYTES * 1024 * 1024)
    return { ...base, ...nothing, status: "rejected", rejected: "too_large" };
  if (ext === ".zip")
    // A zipped shapefile gets the board's findings: no .prj, three shapes outside, two that cross.
    return {
      ...base,
      status: "needs_you",
      parts: [".shp", ".shx", ".dbf"],
      shapes: 48,
      problems: [
        { kind: "projection_missing" },
        { kind: "outside", shapes: [7, 31, 44] },
        { kind: "self_crossing", shapes: [12, 19] },
      ],
      importable: 45,
    };
  // A file the demo holds is read for real: its features are its shapes.
  const read = bytes ? geojsonShapes(bytes) : undefined;
  if (read === null)
    return { ...base, ...nothing, status: "rejected", rejected: "unsupported_format" };
  const shapes = read ?? 45;
  return { ...base, status: "ready", parts: [], shapes, problems: [], importable: shapes };
}

const kmToDeg = (at: LngLat, x: number, y: number): LngLat => [
  at[0] + x / (111.32 * Math.cos((at[1] * Math.PI) / 180)),
  at[1] + y / 110.57,
];

/** The sample outlines of one imported file, on the landward side of each area, nearest first. */
function zonesOf(
  world: World,
  set: StoredBoundarySet,
  leaves: readonly LeafSlot[],
): PlanningZone[] {
  const name = set.fileName.replace(/\.[a-z0-9]+$/i, "");
  let given = 0;
  return ZONE_LEAVES.flatMap(({ leaf, share }, at) => {
    // The last area takes what is left, so the outlines add up to the file's shapes.
    const count =
      at === ZONE_LEAVES.length - 1 ? set.shapes - given : Math.round(set.shapes * share);
    given += count;
    if (!leaves.includes(leaf)) return [];
    const { centre, inland } = world.def.leaves[leaf];
    const cells: { x: number; y: number; d: number }[] = [];
    for (let q = -6; q <= 6; q += 1)
      for (let r = -6; r <= 6; r += 1) {
        const x = ZONE_KM * Math.sqrt(3) * (q + r / 2);
        const y = ZONE_KM * 1.5 * r;
        if (x * inland[0] + y * inland[1] < -ZONE_KM * 0.6) continue;
        cells.push({ x, y, d: Math.hypot(x, y) });
      }
    cells.sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y);
    return cells.slice(0, count).map((c, i) => {
      const middle = kmToDeg(centre, c.x, c.y);
      return {
        id: `${set.id}_${leaf}_${i + 1}`,
        name: `${name} ${leaf.toUpperCase()}-${i + 1}`,
        polygon: Array.from({ length: 7 }, (_, k) => {
          const a = (Math.PI / 180) * (60 * (k % 6) - 30);
          return kmToDeg(middle, ZONE_KM * Math.cos(a), ZONE_KM * Math.sin(a));
        }),
      };
    });
  });
}

const setOf = (world: World, s: StoredBoundarySet): BoundarySet => ({
  id: s.id,
  fileName: s.fileName,
  shapes: s.shapes,
  importedAt: world.at(s.at),
  by: world.officialRef(s.by),
  ...(s.fileId ? { fileId: s.fileId } : {}),
});

function boundaries({ world, official }: Caller, rt: FixtureRuntime): BoundariesView {
  return {
    own: adminOf(rt).boundaries.map((s) => setOf(world, s)),
    limits: { megabytes: MAX_MEGABYTES, shapes: MAX_SHAPES },
    sampleFile: world.def.gis.sampleFile,
    can: { import: official.can.manageSettings },
  };
}

export function settingsFixture(rt: FixtureRuntime): SettingsApi {
  return {
    getSignInSettings: () => rt.read("getSignInSettings", () => signIn(manager(rt), rt)),

    saveSignInPolicy: ({ idempotencyKey, revision, ...input }) =>
      rt.write("saveSignInPolicy", idempotencyKey, () => {
        const caller = manager(rt);
        const record = `signin:${caller.world.authority.id}`;
        checkRevision(rt.state, record, revision);
        if (![4, 8, 12].includes(input.sessionHours))
          throw invalid([{ field: "sessionHours", message: "Choose 4, 8 or 12 hours." }]);
        adminOf(rt).signInPolicy = {
          requireSso: input.requireSso === true,
          sessionHours: input.sessionHours,
          reauthForRecords: input.reauthForRecords === true,
        };
        bumpRevision(rt.state, record);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: t("saved_sign_in_policy", { hours: input.sessionHours }),
          academy: "all",
        });
        return signIn(caller, rt);
      }),

    runSignInTest: ({ idempotencyKey }) =>
      rt.write("runSignInTest", idempotencyKey, () => {
        const caller = manager(rt);
        adminOf(rt).signInTest = { at: LOCAL_NOW, by: caller.official.key };
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: t("tested_sign_in"),
          academy: "all",
        });
        return testOf(caller.world, LOCAL_NOW, caller.world.officialRef(caller.official.key));
      }),

    getBrandSettings: () => rt.read("getBrandSettings", () => brand(manager(rt), rt)),

    saveBrandDraft: ({ idempotencyKey, revision, ...input }) =>
      rt.write("saveBrandDraft", idempotencyKey, () => {
        const caller = manager(rt);
        const record = `brand:${caller.world.authority.id}`;
        checkRevision(rt.state, record, revision);
        brandOf(rt, caller.world).draft = cleanBrand(withClaimedLogos(rt, caller, input));
        syncBrandFiles(rt, caller.world);
        bumpRevision(rt.state, record);
        return brand(caller, rt);
      }),

    publishBrand: ({ idempotencyKey, revision }) =>
      rt.write("publishBrand", idempotencyKey, () => {
        const caller = manager(rt);
        const record = `brand:${caller.world.authority.id}`;
        checkRevision(rt.state, record, revision);
        const before = brand(caller, rt);
        if (before.changes === 0) throw refused("Nothing has changed.", "nothing_to_publish");
        const stored = brandOf(rt, caller.world);
        const version = before.versions.length + 1;
        stored.published = before.draft;
        stored.draft = null;
        bumpRevision(rt.state, record);
        stored.versions.push({
          version,
          at: LOCAL_NOW,
          by: caller.official.key,
          colour: before.draft.colour,
        });
        // Publishing is what ends "no brand published yet".
        rt.state.shows = { ...rt.state.shows, brandNotPublished: false };
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: t("published_brand", { version }),
          academy: "all",
        });
        return brand(rt.caller("settings"), rt);
      }),

    discardBrandDraft: ({ idempotencyKey }) =>
      rt.write("discardBrandDraft", idempotencyKey, () => {
        const caller = manager(rt);
        brandOf(rt, caller.world).draft = null;
        syncBrandFiles(rt, caller.world);
        bumpRevision(rt.state, `brand:${caller.world.authority.id}`);
        return brand(caller, rt);
      }),

    checkBrandAddress: ({ idempotencyKey }) =>
      rt.write("checkBrandAddress", idempotencyKey, () => {
        const caller = manager(rt);
        adminOf(rt).brandAddressCheckedAt = LOCAL_NOW;
        return brand(caller, rt);
      }),

    getConnections: () =>
      rt.read("getConnections", (): ConnectionsView => {
        const caller = manager(rt);
        return {
          checkedAt: caller.world.at(LOCAL_WORKED_OUT_AT),
          connections: CONNECTIONS.map((kind) => connectionOf(caller, rt, kind)),
          can: { manage: caller.official.can.manageSettings },
        };
      }),

    getConnection: ({ id }) =>
      rt.read("getConnection", () => connectionDetail(manager(rt), rt, id)),

    retryConnection: ({ id, idempotencyKey }) =>
      rt.write("retryConnection", idempotencyKey, () => {
        const caller = manager(rt);
        const before = connectionDetail(caller, rt, id);
        if (before.status === "not_connected")
          throw refused("This connection does not exist yet.", "not_connected");
        const admin = adminOf(rt);
        admin.connections[id] = { ...admin.connections[id], retriedAt: LOCAL_NOW };
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: t("checked_connection", { kind: before.kind }),
          academy: "all",
        });
        return connectionDetail(caller, rt, id);
      }),

    askToConnect: ({ id, idempotencyKey }) =>
      rt.write("askToConnect", idempotencyKey, () => {
        const caller = manager(rt);
        const before = connectionDetail(caller, rt, id);
        if (before.status !== "not_connected")
          throw refused("This connection already exists.", "already_connected");
        const admin = adminOf(rt);
        admin.connections[id] = { ...admin.connections[id], askedOn: LOCAL_TODAY };
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: t("asked_connection", { kind: before.kind }),
          academy: "all",
        });
        return connectionDetail(caller, rt, id);
      }),

    getBoundaries: () => rt.read("getBoundaries", () => boundaries(manager(rt), rt)),

    inspectBoundaryFile: ({ fileName, sizeBytes, fileId, idempotencyKey }) =>
      rt.write("inspectBoundaryFile", idempotencyKey, () => {
        const caller = manager(rt);
        if (fileId !== undefined) {
          const f = claimFile(rt, fileId, officialUploader(caller), ["boundary_import"], "fileId");
          return checkFile(caller.world, f.name, f.size, objectStoreOf(rt).bytesOf(f.id));
        }
        const name = String(fileName ?? "").trim();
        if (!name) throw invalid([{ field: "fileName", message: "Choose a file." }]);
        return checkFile(caller.world, name, Number(sizeBytes) || 0);
      }),

    importBoundaries: ({ idempotencyKey, ...input }) =>
      rt.write("importBoundaries", idempotencyKey, () => {
        const caller = manager(rt);
        const { world } = caller;
        const file =
          input.fileId !== undefined
            ? claimFile(rt, input.fileId, officialUploader(caller), ["boundary_import"], "fileId")
            : null;
        const check = file
          ? checkFile(world, file.name, file.size, objectStoreOf(rt).bytesOf(file.id))
          : checkFile(world, String(input.fileName ?? "").trim(), Number(input.sizeBytes) || 0);
        if (check.status === "rejected")
          throw refused("This file cannot be read.", "file_rejected");
        if (!check.nameColumns.includes(input.nameColumn))
          throw invalid([{ field: "nameColumn", message: "Choose the column names come from." }]);
        const needsProjection = check.problems.some((p) => p.kind === "projection_missing");
        if (needsProjection && !check.projections.some((p) => p.id === input.projection))
          throw refused("Choose the projection of this file.", "projection_needed");
        const crossing = check.problems.find((p) => p.kind === "self_crossing");
        const shapes = check.importable - (crossing && !input.repair ? crossing.shapes.length : 0);
        const admin = adminOf(rt);
        const stored: StoredBoundarySet = {
          id: `bnd_${admin.boundaries.length + 1}_${shapes}`,
          fileName: check.fileName,
          shapes,
          at: LOCAL_NOW,
          by: caller.official.key,
          ...(file ? { fileId: file.id } : {}),
        };
        admin.boundaries.push(stored);
        if (file) attachFiles(rt, `boundary:${stored.id}`, [file.id]);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: t("imported_boundaries", { shapes }),
          academy: "all",
        });
        return setOf(world, stored);
      }),

    removeBoundaries: ({ id, idempotencyKey }) =>
      rt.write("removeBoundaries", idempotencyKey, () => {
        const caller = manager(rt);
        const admin = adminOf(rt);
        if (!admin.boundaries.some((b) => b.id === id)) throw notFound();
        admin.boundaries = admin.boundaries.filter((b) => b.id !== id);
        attachFiles(rt, `boundary:${id}`, []);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: t("removed_boundaries"),
          academy: "all",
        });
        return boundaries(caller, rt);
      }),

    getPlanningZones: () =>
      rt.read("getPlanningZones", () => {
        const { world, official } = rt.caller();
        if (!official.can.sections.includes("map") && !official.can.manageSettings)
          throw new ApiError("permission_denied", "Your role does not include the map.");
        // Cut to reach: an outline in an area the caller does not see is not sent.
        return {
          zones: adminOf(rt).boundaries.flatMap((set) => zonesOf(world, set, official.leaves)),
        };
      }),
  };
}

/** The offices in the fixture's order, for the tests of this domain. */
export const SETTINGS_OFFICES = OFFICES.map((slot) => ({ slot, leaves: LEAF_OFFICE }));
