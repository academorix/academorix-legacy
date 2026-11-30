/*
 * The sign-in session's services answer in their own shapes (identity and tenancy, branch
 * `claude/signin-realms-48f164`, read from their code and from the local instance on 16 Nov 2026); the
 * Oversight contract's types were written before they existed. This file is the one place that reads one
 * into the other, for the routes whose `service` is `identity` or `tenancy`. Every mapper takes
 * what the wire says and gives what the contract promises, invents nothing it cannot know and keeps what
 * it is told (a value it has no place for is dropped, not guessed).
 *
 * Differences found, each mapped below (apps/academorix/docs/src/internal/specs/oversight-api.md 11):
 *   getSignInContext      names are plain strings, `copy` and `defaultLocale` can be null, `legal` is two urls
 *   getAuthorityPrincipal `{ principal: { authorityID, role, admin, allReach, officeIDs, areaIDs, sports } }`
 *   listSecurityEvents    `{ events: [{ action, actorId, at, details, realmKind, subjectId }] }`, no id, no role
 *   completeStepUp        `{ confirmedAt }`; a wrong code is a 403, a lock a 429, neither with attempts left
 *   getInvitation         `authority` has a plain name and no brand
 *   signOut               `{ success: true }`
 * The three device calls are answered by the host's Worker in the contract's own shapes
 * (`apps/oversight/oversight/src/worker/sessions.ts`), because the API's lists carry every session's bearer.
 */
import type { Page } from "../../contracts/common";
import {
  SESSION_DEFAULTS,
  type AuthorityPrincipalView,
  type InvitationLookup,
  type SecurityAction,
  type SecurityEvent,
  type SignInContext,
  type StepUpResult,
} from "../../contracts/auth";
import type { OfficialRole } from "../../contracts/session";
import type { OversightMethod } from "./routes";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/** A plain string as the contract's localized text (English is always there). */
const text = (v: unknown, fallback = ""): { en: string } => ({ en: str(v) ?? fallback });

/** `GET /public/sign-in/context?host=`. */
export function signInContextFromWire(body: unknown): SignInContext {
  const unknownHost: SignInContext = {
    outcome: "unknown_host",
    realm: null,
    brand: null,
    copy: null,
    languages: null,
    defaultLocale: null,
    methods: null,
    discovery: null,
    legal: null,
    environment: null,
    host: null,
  };
  if (!isRecord(body) || body["outcome"] !== "found" || !isRecord(body["realm"]))
    return unknownHost;
  const realm = body["realm"];
  // An authority host only: the contract has no other kind (an organization's host is the console's).
  if (realm["kind"] !== "authority") return unknownHost;
  const brand = isRecord(body["brand"]) ? body["brand"] : {};
  const copy = isRecord(body["copy"]) ? body["copy"] : {};
  const methods = isRecord(body["methods"]) ? body["methods"] : {};
  const legal = isRecord(body["legal"]) ? body["legal"] : {};
  const languages = strings(body["languages"]);
  const name = str(realm["name"]) ?? "";
  const surface = realm["surface"];
  const links = [
    ["privacy", "Privacy", str(legal["privacyUrl"])],
    ["terms", "Terms", str(legal["termsUrl"])],
  ] as const;
  return {
    outcome: "found",
    realm: {
      kind: "authority",
      name: text(name),
      shortName: str(realm["shortName"]) ?? name.slice(0, 24),
      surface: surface === "register" || surface === "portal" ? surface : "officials",
    },
    brand: {
      accent: str(brand["accent"]),
      logoUrl: str(brand["logoUrl"]),
      logoDarkUrl: str(brand["logoDarkUrl"]),
    },
    copy: { heading: text(copy["heading"]), welcome: text(copy["welcome"]) },
    languages: languages.length ? languages : ["en"],
    defaultLocale: str(body["defaultLocale"]) ?? languages[0] ?? "en",
    methods: {
      allowed: strings(methods["allowed"]).filter(
        (m): m is "sso" | "passkey" => m === "sso" || m === "passkey",
      ),
      required: Array.isArray(methods["required"])
        ? strings(methods["required"]).filter(
            (m): m is "sso" | "passkey" => m === "sso" || m === "passkey",
          )
        : null,
      sso: (Array.isArray(methods["sso"]) ? methods["sso"] : []).flatMap((b) =>
        isRecord(b) && typeof b["key"] === "string"
          ? [
              {
                key: b["key"],
                label: text(b["label"], b["key"]),
                protocol: b["protocol"] === "oidc" ? ("oidc" as const) : ("saml" as const),
              },
            ]
          : [],
      ),
    },
    discovery: body["discovery"] === true,
    legal: links.flatMap(([key, label, url]) => (url ? [{ key, label: { en: label }, url }] : [])),
    environment:
      body["environment"] === "staging" || body["environment"] === "production"
        ? body["environment"]
        : "beta",
    host: str(body["host"]) ?? "",
  };
}

/** `GET /identity/authority/me`. */
export function principalFromWire(body: unknown): AuthorityPrincipalView {
  const p = isRecord(body) && isRecord(body["principal"]) ? body["principal"] : {};
  const id = str(p["authorityID"]) ?? "";
  const sports = p["sports"];
  return {
    principal: "authority",
    authority: {
      authorityId: id,
      role: (str(p["role"]) ?? "inspector") as OfficialRole,
      admin: p["admin"] === true,
      allReach: p["allReach"] === true,
      officeIds: strings(p["officeIDs"]),
      areaIds: strings(p["areaIDs"]),
      sports: Array.isArray(sports) ? (strings(sports) as never) : null,
    },
    realm: { kind: "authority", id },
  };
}

/** `GET /authority/security-events`. */
export function securityEventsFromWire(body: unknown): Page<SecurityEvent> {
  const events = isRecord(body) && Array.isArray(body["events"]) ? body["events"] : [];
  const items = events.flatMap((e, i): SecurityEvent[] => {
    if (!isRecord(e) || typeof e["action"] !== "string" || typeof e["at"] !== "string") return [];
    const details = isRecord(e["details"]) ? e["details"] : {};
    const reason = details["reason"];
    const counts = Object.fromEntries(
      Object.entries(details).filter(([, v]) => typeof v === "number"),
    ) as Record<string, number>;
    const actorId = str(e["actorId"]);
    return [
      {
        // The wire has no id: the time, the action and the position are stable for one answer.
        id: `${e["at"]}:${e["action"]}:${i}`,
        at: e["at"],
        action: e["action"] as SecurityAction,
        actor: actorId ? { id: actorId } : null,
        ...(reason === "idle" || reason === "absolute" || reason === "method" ? { reason } : {}),
        ...(Object.keys(counts).length ? { counts } : {}),
      },
    ];
  });
  // The wire does not page yet: one page, its length is the total, and no cursor is made up.
  return { items, total: items.length };
}

/**
 * `POST /identity/me/step-up` answers `{ confirmedAt }`. The window is the authority's (`stepUp.minutes`,
 * default ten) and the wire does not say it: the default is used, and the session read (`auth.stepUpUntil`)
 * replaces it as soon as it is asked again, which a confirmed step-up always does.
 */
export function stepUpFromWire(body: unknown, now: number = Date.now()): StepUpResult {
  const at = isRecord(body) ? Date.parse(str(body["confirmedAt"]) ?? "") : NaN;
  const from = Number.isFinite(at) ? at : now;
  return {
    outcome: "elevated",
    authLevel: "elevated",
    stepUpUntil: new Date(from + SESSION_DEFAULTS.stepUpMinutes * 60_000).toISOString(),
  };
}

/** `GET /public/authority/invitations/:token`. */
export function invitationFromWire(body: unknown): InvitationLookup {
  if (!isRecord(body)) return { state: "unknown" };
  const state = body["state"];
  if (state === "used") return { state: "used" };
  const a = isRecord(body["authority"]) ? body["authority"] : null;
  if ((state !== "open" && state !== "expired") || !a) return { state: "unknown" };
  const name = str(a["name"]) ?? "";
  const shortName = str(a["shortName"]) ?? name.slice(0, 24);
  return {
    state,
    authority: {
      shortName,
      name: text(name),
      // The wire has no brand: an unpublished one, so the page keeps the Academorix look.
      brand: {
        colour: "#1f6feb",
        markInitials: shortName.slice(0, 2).toUpperCase(),
        published: false,
        headingFont: "academorix-display",
      },
    },
    role: (str(body["role"]) ?? "inspector") as OfficialRole,
    emailDomain: str(body["emailDomain"]) ?? "",
    expiresAt: str(body["expiresAt"]) ?? "",
  };
}

/** What each identity or tenancy route's success body becomes. Methods not listed are passed through. */
export const WIRE_RESPONSES: Partial<Record<OversightMethod, (body: unknown) => unknown>> = {
  getSignInContext: signInContextFromWire,
  getAuthorityPrincipal: principalFromWire,
  listSecurityEvents: securityEventsFromWire,
  completeStepUp: (body) => stepUpFromWire(body),
  getInvitation: invitationFromWire,
  signOut: () => undefined,
};
