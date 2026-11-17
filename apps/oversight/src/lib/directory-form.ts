import type {
  AccessRole,
  AuthorityReach,
  DirectoryAttributeMap,
  DirectoryConnection,
  DirectoryDomain,
  DirectoryField,
  DirectoryProtocol,
  ProvisioningStatus,
  SaveDirectoryConnectionInput,
  SignInTestRun,
  SignInTestStep,
} from "@academorix/oversight-api";

/*
 * The rules of the directory form, with no React (the node test runs this file as it is): the draft a
 * connection becomes in the form, what is sent back, what the form may say is wrong before the server does,
 * the certificate read from a chosen file, the sign-in test in lines, and the domain and provisioning
 * facts a screen words. The server decides; this keeps a form from asking what the contract refuses.
 *
 * Secrets: a client secret is write-only (typed, sent, never shown again; empty means keep the saved one)
 * and so is a certificate (PEM text read from a chosen file on this device and sent as text, never uploaded as
 * a file; empty means keep the saved one). A private key is refused before it is even held. A group gives a
 * role and a reach, never administration: there is no field for it.
 */

export type GroupReach =
  | { kind: "all" }
  | { kind: "office"; officeId: string }
  /** A reach the form cannot edit (an area, several offices, a sport): kept exactly as it is. */
  | { kind: "fixed"; grant: AuthorityReach };

export interface GroupDraft {
  /** Keeps a row's identity while it is edited. */
  key: string;
  group: string;
  role: AccessRole | "";
  reach: GroupReach | null;
}

export interface DirectoryDraft {
  protocol: DirectoryProtocol;
  label: string;
  saml: { entityId: string; signInUrl: string; certificate: string };
  oidc: { issuer: string; clientId: string; clientSecret: string };
  attributeMap: DirectoryAttributeMap;
  jit: boolean;
  groups: GroupDraft[];
}

export function reachOfGrant(grant: AuthorityReach): GroupReach {
  if (grant.allReach) return { kind: "all" };
  if (grant.officeIds.length === 1 && grant.areaIds.length === 0 && !grant.sports?.length)
    return { kind: "office", officeId: grant.officeIds[0]! };
  return { kind: "fixed", grant };
}

export function grantOfReach(reach: GroupReach): AuthorityReach {
  if (reach.kind === "all") return { allReach: true, officeIds: [], areaIds: [], sports: null };
  if (reach.kind === "office")
    return { allReach: false, officeIds: [reach.officeId], areaIds: [], sports: null };
  return reach.grant;
}

export function draftOf(c: DirectoryConnection): DirectoryDraft {
  return {
    protocol: c.protocol,
    label: c.label,
    saml: { entityId: c.saml?.entityId ?? "", signInUrl: c.saml?.signInUrl ?? "", certificate: "" },
    oidc: { issuer: c.oidc?.issuer ?? "", clientId: c.oidc?.clientId ?? "", clientSecret: "" },
    attributeMap: { ...c.attributeMap },
    jit: c.jit,
    groups: c.groupToRole.map((g, i) => ({
      key: `g${i}`,
      group: g.group,
      role: g.role,
      reach: reachOfGrant(g.reach),
    })),
  };
}

export const emptyGroup = (key: string): GroupDraft => ({
  key,
  group: "",
  role: "",
  reach: null,
});

/** The form's change against the saved connection: a typed secret or a chosen certificate counts. */
export function isChanged(base: DirectoryConnection, draft: DirectoryDraft): boolean {
  const was = draftOf(base);
  const strip = (d: DirectoryDraft) => ({ ...d, groups: d.groups.map(({ key: _key, ...g }) => g) });
  return JSON.stringify(strip(was)) !== JSON.stringify(strip(draft));
}

/** What the call takes: only the chosen protocol's fields, trimmed; a secret or certificate only when given. */
export function inputOf(
  draft: DirectoryDraft,
): Omit<SaveDirectoryConnectionInput, "idempotencyKey" | "revision"> {
  const base = {
    protocol: draft.protocol,
    label: draft.label.trim(),
    attributeMap: {
      email: draft.attributeMap.email.trim(),
      name: draft.attributeMap.name.trim(),
      groups: draft.attributeMap.groups.trim(),
    },
    jit: draft.jit,
    groupToRole: draft.groups.map((g) => ({
      group: g.group.trim(),
      role: g.role as AccessRole,
      reach: g.reach ? grantOfReach(g.reach) : grantOfReach({ kind: "all" }),
    })),
  };
  if (draft.protocol === "saml")
    return {
      ...base,
      saml: {
        entityId: draft.saml.entityId.trim(),
        signInUrl: draft.saml.signInUrl.trim(),
        ...(draft.saml.certificate.trim() ? { certificate: draft.saml.certificate.trim() } : {}),
      },
    };
  return {
    ...base,
    oidc: {
      issuer: draft.oidc.issuer.trim(),
      clientId: draft.oidc.clientId.trim(),
      ...(draft.oidc.clientSecret.trim() ? { clientSecret: draft.oidc.clientSecret.trim() } : {}),
    },
  };
}

/* ───────────────────────────────── what is wrong, before the server says ───────────────────────────────── */

export type ProblemReason =
  | "required"
  | "https"
  | "pem"
  | "private_key"
  | "personal"
  | "duplicate"
  | "too_many"
  | "role"
  | "reach"
  /** The server refused the attribute names without saying which (missing, or one it never asks for). */
  | "attribute"
  /** The server refused a group's name (empty, too long or used twice). */
  | "group_name";

export interface Problem {
  /** The server's field name (`label`, `saml.entityId`, `attributeMap.email`, `groupToRole[2].role` ...). */
  field: string;
  reason: ProblemReason;
}

/** An https address with a host that has a dot, as the server takes it. */
export const isHttps = (v: string): boolean => /^https:\/\/[^\s/]+\.[^\s/]+\S*$/i.test(v.trim());

/** An attribute that would carry an identity number, a phone number or a photo: Oversight never asks. */
export const asksForPersonalAttribute = (attribute: string): boolean =>
  /national|identity|passport|\bid[-_ ]?number|phone|mobile|tel\b|photo|picture|avatar/i.test(
    attribute,
  );

const FIELD_LIMITS = {
  label: 60,
  entity: 300,
  client: 200,
  secret: 500,
  attribute: 80,
  group: 100,
};

/**
 * Everything the form can tell is wrong without asking. A saved certificate or secret (`saved`) is
 * kept when the field is left empty; the first one is required.
 */
export function validateDraft(
  draft: DirectoryDraft,
  options: {
    hasCertificate: boolean;
    hasSecret: boolean;
    maxGroups: number;
    roles: readonly AccessRole[];
  },
): Problem[] {
  const out: Problem[] = [];
  const add = (field: string, reason: ProblemReason) => out.push({ field, reason });
  const label = draft.label.trim();
  if (!label || label.length > FIELD_LIMITS.label) add("label", "required");
  if (draft.protocol === "saml") {
    const { entityId, signInUrl, certificate } = draft.saml;
    if (!entityId.trim() || entityId.trim().length > FIELD_LIMITS.entity)
      add("saml.entityId", "required");
    if (!signInUrl.trim()) add("saml.signInUrl", "required");
    else if (!isHttps(signInUrl)) add("saml.signInUrl", "https");
    if (!certificate.trim()) {
      if (!options.hasCertificate) add("saml.certificate", "required");
    } else {
      const read = certificateFromText(certificate);
      if (!read.ok) add("saml.certificate", read.reason === "private_key" ? "private_key" : "pem");
    }
  } else {
    const { issuer, clientId, clientSecret } = draft.oidc;
    if (!issuer.trim()) add("oidc.issuer", "required");
    else if (!isHttps(issuer)) add("oidc.issuer", "https");
    if (!clientId.trim() || clientId.trim().length > FIELD_LIMITS.client)
      add("oidc.clientId", "required");
    if (!clientSecret.trim() && !options.hasSecret) add("oidc.clientSecret", "required");
    if (clientSecret.trim().length > FIELD_LIMITS.secret) add("oidc.clientSecret", "required");
  }
  for (const field of ["email", "name", "groups"] as const) {
    const value = draft.attributeMap[field].trim();
    if (!value || value.length > FIELD_LIMITS.attribute) add(`attributeMap.${field}`, "required");
    else if (asksForPersonalAttribute(value)) add(`attributeMap.${field}`, "personal");
  }
  if (draft.groups.length > options.maxGroups) add("groupToRole", "too_many");
  const seen = new Set<string>();
  draft.groups.forEach((g, i) => {
    const name = g.group.trim();
    if (!name || name.length > FIELD_LIMITS.group) add(`groupToRole[${i}].group`, "required");
    else if (seen.has(name)) add(`groupToRole[${i}].group`, "duplicate");
    seen.add(name);
    if (g.role === "" || !options.roles.includes(g.role)) add(`groupToRole[${i}].role`, "role");
    if (g.reach === null) add(`groupToRole[${i}].reach`, "reach");
  });
  return out;
}

/** The problem of a field (or of a field's rows: `groupToRole[2]` matches `groupToRole[2].role`), if any. */
export function problemOf(problems: readonly Problem[], field: string): Problem | undefined {
  return problems.find(
    (p) => p.field === field || p.field.startsWith(`${field}.`) || p.field.startsWith(`${field}[`),
  );
}

/**
 * The server's refusal in the form's field names. It says `attributeMap` for any of the three attributes and
 * `groupToRole` for too many groups; the form marks all three attributes then. The reason is the one the field's
 * own rule would have given.
 */
export function problemsFromServer(fields: readonly string[]): Problem[] {
  const out: Problem[] = [];
  for (const f of fields) {
    if (f === "attributeMap" || f.startsWith("attributeMap."))
      for (const a of ["email", "name", "groups"])
        out.push({ field: `attributeMap.${a}`, reason: "attribute" });
    else if (f === "groupToRole") out.push({ field: f, reason: "too_many" });
    else if (f === "saml.certificate") out.push({ field: f, reason: "pem" });
    else if (f === "saml.signInUrl" || f === "oidc.issuer") out.push({ field: f, reason: "https" });
    else if (/^groupToRole\[\d+\]\.role$/.test(f)) out.push({ field: f, reason: "role" });
    else if (/^groupToRole\[\d+\]\.reach$/.test(f)) out.push({ field: f, reason: "reach" });
    else if (/^groupToRole\[\d+\]\.group$/.test(f)) out.push({ field: f, reason: "group_name" });
    else out.push({ field: f, reason: "required" });
  }
  return out;
}

/* ───────────────────────────────── the certificate, read from a chosen file ───────────────────────────────── */

/** A certificate file is a few kilobytes of text: a bigger one is not read at all. */
export const MAX_CERTIFICATE_BYTES = 20_000;

export type CertificateRead =
  | { ok: true; pem: string }
  | { ok: false; reason: "private_key" | "not_pem" | "too_large" };

/** Whether a file of this size may be read (checked before `File.text()`, so nothing big is held). */
export const certificateFileFits = (bytes: number): boolean =>
  Number.isFinite(bytes) && bytes > 0 && bytes <= MAX_CERTIFICATE_BYTES;

/**
 * The first public certificate of a text: a private key anywhere in it is refused whole (nothing of
 * it is kept), and only a PEM certificate block is taken, so a bundle with a chain gives its first.
 */
export function certificateFromText(text: string): CertificateRead {
  if (text.length > MAX_CERTIFICATE_BYTES) return { ok: false, reason: "too_large" };
  if (/PRIVATE KEY/.test(text)) return { ok: false, reason: "private_key" };
  const m = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(text);
  if (!m) return { ok: false, reason: "not_pem" };
  const body = m[0].replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return { ok: false, reason: "not_pem" };
  return { ok: true, pem: m[0] };
}

/* ───────────────────────────────────────── the sign-in test, in lines ───────────────────────────────────────── */

export const TEST_STEPS = ["reachable", "certificate", "attributes", "groups"] as const;

export interface TestLine {
  step: SignInTestStep["step"];
  passed: boolean;
  /** The run stopped before this step: it has no result. */
  notRun: boolean;
  /** The catalogue key's tail: `ok`, or the server's reason, or `missing`, `not_run`. */
  code: string;
  ms?: number;
  daysLeft?: number;
  /** Fields the directory did not send (the screen names them). */
  missing?: readonly DirectoryField[];
  mapped?: number;
  unmapped?: number;
}

/** The four steps of a run, in order: each with its result, or "not run" after the first that failed. */
export function testReport(run: SignInTestRun): TestLine[] {
  return TEST_STEPS.map((step): TestLine => {
    const s = run.steps.find((x) => x.step === step);
    if (!s) return { step, passed: false, notRun: true, code: "not_run" };
    switch (s.step) {
      case "reachable":
        return {
          step,
          passed: s.passed,
          notRun: false,
          code: s.passed ? "ok" : (s.reason ?? "unreachable"),
          ...(s.ms !== undefined ? { ms: s.ms } : {}),
        };
      case "certificate":
        return {
          step,
          passed: s.passed,
          notRun: false,
          code: s.passed ? "ok" : (s.reason ?? "expired"),
          ...(s.daysLeft !== undefined ? { daysLeft: s.daysLeft } : {}),
        };
      case "attributes":
        return {
          step,
          passed: s.passed,
          notRun: false,
          code: s.passed ? "ok" : "missing",
          missing: s.missing,
        };
      case "groups":
        return {
          step,
          passed: s.passed,
          notRun: false,
          code: s.passed ? "ok" : (s.reason ?? "no_group_gives_a_role"),
          mapped: s.mapped.length,
          unmapped: s.unmapped.length,
        };
    }
  });
}

/** `passed`: all four steps passed; `failed`: one did not; `none`: never run. */
export function testVerdict(run: SignInTestRun | null): "none" | "passed" | "failed" {
  if (!run) return "none";
  return run.passed && run.steps.length === TEST_STEPS.length ? "passed" : "failed";
}

/* ─────────────────────────────────────────── domains and provisioning ─────────────────────────────────────────── */

const DOMAIN = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/** What a person typed as a domain, as one: no scheme, no address part, no path, lower case. */
export function normaliseDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^.*@/, "")
    .replace(/[/?#].*$/, "")
    .replace(/\.$/, "");
}

export const isDomain = (d: string): boolean => DOMAIN.test(d);

export type DomainAction = "verify" | "remove";

/** What a domain's row offers: a pending one is verified or removed, a verified one only removed. */
export function domainActions(d: DirectoryDomain): DomainAction[] {
  return d.status === "pending" ? ["verify", "remove"] : ["remove"];
}

/** Whether adding this domain is already on the list (the form does not ask the server for that). */
export const hasDomain = (domains: readonly DirectoryDomain[], domain: string): boolean =>
  domains.some((d) => d.domain === domain);

/**
 * Single sign-on is ready where the connection passes its test (or has none yet) and at least one domain
 * is verified: that is when "single sign-on where connected" holds for the authority's addresses.
 */
export const ssoReady = (c: DirectoryConnection): boolean =>
  c.status === "configured" && c.domains.some((d) => d.status === "verified");

/** A running sync is asked about again until it finishes. */
export const isRunning = (s: ProvisioningStatus | undefined): boolean => s?.state === "running";

/** What a sync refused to do, in total: a change to an administrator and a re-activation of a suspended member. */
export const skippedTotal = (s: ProvisioningStatus): number =>
  s.last ? s.last.skipped.administrators + s.last.skipped.suspended : 0;
