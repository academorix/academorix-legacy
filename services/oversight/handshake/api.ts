import { fromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";

import { authorityCaller, holdsAsStaff, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { sendContactCode } from "./mail";
import { getOrm } from "./orm";
import {
  CODE_WINDOW_SECONDS,
  CONTACT_CODE_RETRY_SECONDS,
  HANDSHAKE_ROLES,
  LICENCE_CONTACT_ROLES,
  isAcademyRef,
  isContactLanguage,
  isEmail,
  isInspectionId,
  isPhase,
  isRepresentativeRole,
  isTokenShape,
  maskEmail,
  representativeNameOf,
} from "./rules";
import { handshakeKey } from "./secret";
import {
  beginHandshake,
  completePublic,
  confirmInApp,
  handshakeStatus,
  issueContactCode,
  readLicenceContact,
  saveLicenceContact,
  type Confirmation,
  type Refusal,
  type Representative,
} from "./store";
import type {
  BeginHandshakeRequest,
  BeginHandshakeResponse,
  CompletePublicHandshakeRequest,
  ConfirmHandshakeRequest,
  ContactCodeRequestedResponse,
  HandshakeConfirmationResponse,
  HandshakeStatusResponse,
  LicenceContactResponse,
  RequestContactCodeRequest,
  SaveLicenceContactRequest,
  WireRepresentative,
} from "./wire";

/*
 * The inspection handshake (ACA-859, CTO ruling 26 Nov). Three doors:
 *
 *   inspector    `authority` endpoints (an Oversight official's session; authorityCaller()): begin a
 *                handshake, read its state, keep the licence contact.
 *   academy      the academy's person on duty confirms in their own signed-in Academorix app; the
 *                academy is the session's active one, and the role must hold `inspections.confirm`.
 *                The inspector's device alone can never complete a handshake.
 *   public page  an academy off Academorix: a one-time code to the contact on its licence, then the
 *                confirmation with that code and the single-use token.
 *
 * Every refusal of a code reads the same (`oversight_code_invalid`); five wrong tries lock the handshake
 * (`rate_limited`). Codes, tokens and addresses are never logged; the endpoints are `sensitive`.
 */

const now = () => Date.now();

function representativeFrom(v: WireRepresentative | undefined): Representative {
  if (!v || !isRepresentativeRole(v.role))
    throw coded.invalidArgument("invalid_input", "Choose the representative's role.");
  const displayName = representativeNameOf(v.displayName);
  if (!displayName)
    throw coded.invalidArgument(
      "invalid_input",
      "Enter the representative's name (up to 80 characters).",
    );
  return { role: v.role, displayName };
}

/** Throws the one error a refused code gets, after the transaction counted the try. */
function confirmedOrThrow(r: Confirmation | Refusal): HandshakeConfirmationResponse {
  if ("refused" in r) {
    if (r.refused === "locked")
      throw coded.resourceExhausted(
        "rate_limited",
        "Too many wrong codes. Ask the inspector to start the confirmation again.",
      );
    if (r.refused === "already_confirmed")
      throw coded.failedPrecondition(
        "oversight_already_confirmed",
        "Someone at your academy has already confirmed this visit.",
      );
    throw coded.permissionDenied("oversight_code_invalid", "That code does not work.");
  }
  return r;
}

// --- the inspector ------------------------------------------------------------------------------

/**
 * `POST /oversight/handshakes`: the inspector's phone asks for the codes of a new handshake. The
 * codes cover every five-minute window of its ten minutes, so the phone shows the right one offline.
 * A secret answer: shown once, never cached.
 */
export const beginInspectionHandshake = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/oversight/handshakes",
    tags: ["authority"],
    sensitive: true,
  },
  async (req: BeginHandshakeRequest): Promise<BeginHandshakeResponse> =>
    guard(async () => {
      const a = authorityCaller();
      if (!HANDSHAKE_ROLES.includes(a.authority.role))
        throw coded.permissionDenied(
          "missing_permission",
          "Only the visit's inspector can start a confirmation.",
        );
      if (!isInspectionId(req.inspectionId))
        throw coded.invalidArgument("invalid_input", "inspectionId is not an inspection.");
      if (!isPhase(req.phase))
        throw coded.invalidArgument("invalid_input", "Choose start, close or reveal.");
      if (!isAcademyRef(req.academyRef))
        throw coded.invalidArgument(
          "invalid_input",
          "academyRef is not an academy of the register.",
        );
      let academyTenantUuid: string | null = null;
      if (req.academyId !== undefined) {
        try {
          academyTenantUuid = fromPublicId("tenant", req.academyId);
        } catch {
          throw coded.invalidArgument("invalid_input", "academyId is not an Academorix academy.");
        }
      }
      const key = handshakeKey();
      const orm = await getOrm();
      const begun = await withGlobal(orm, (em) =>
        beginHandshake(em, key, now(), {
          authorityId: a.authority.authorityID,
          inspectorId: a.userID,
          inspectionId: req.inspectionId,
          phase: req.phase,
          academyRef: req.academyRef,
          academyTenantUuid,
        }),
      );
      info("inspection handshake begun", { handshakeId: begun.handshakeId, phase: begun.phase });
      return { ...begun, rotateSeconds: CODE_WINDOW_SECONDS };
    }),
);

/** `GET /oversight/handshakes/:handshakeId`: its state for the inspector who began it (anyone else: not found). */
export const getInspectionHandshake = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/oversight/handshakes/:handshakeId",
    tags: ["authority"],
  },
  async ({ handshakeId }: { handshakeId: string }): Promise<HandshakeStatusResponse> =>
    guard(async () => {
      const a = authorityCaller();
      const notFound = () => coded.notFound("oversight_not_found", "not found");
      if (!/^[0-9a-f-]{36}$/.test(handshakeId)) throw notFound();
      const orm = await getOrm();
      const status = await withGlobal(orm, (em) =>
        handshakeStatus(
          em,
          now(),
          { authorityId: a.authority.authorityID, inspectorId: a.userID },
          handshakeId,
        ),
      );
      if (!status) throw notFound();
      return status;
    }),
);

function licenceKeeper() {
  const a = authorityCaller();
  if (!LICENCE_CONTACT_ROLES.includes(a.authority.role) && !a.authority.admin)
    throw coded.permissionDenied(
      "missing_permission",
      "Your role cannot change the licence register.",
    );
  return a;
}

/** `PUT /oversight/licences/:academyRef/contact`: who gets the one-time code for an academy off Academorix. */
export const saveHandshakeLicenceContact = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/oversight/licences/:academyRef/contact",
    tags: ["authority"],
    sensitive: true,
  },
  async (req: SaveLicenceContactRequest): Promise<LicenceContactResponse> =>
    guard(async () => {
      const a = licenceKeeper();
      if (!isAcademyRef(req.academyRef))
        throw coded.invalidArgument(
          "invalid_input",
          "academyRef is not an academy of the register.",
        );
      const email = typeof req.email === "string" ? req.email.trim().toLowerCase() : "";
      if (!isEmail(email))
        throw coded.invalidArgument("invalid_input", "Enter the contact's email address.");
      if (!isContactLanguage(req.language))
        throw coded.invalidArgument("invalid_input", "Choose English, Arabic or Russian.");
      const orm = await getOrm();
      const saved = await withGlobal(orm, (em) =>
        saveLicenceContact(em, now(), {
          authorityId: a.authority.authorityID,
          academyRef: req.academyRef,
          email,
          language: req.language,
          updatedBy: a.userID,
        }),
      );
      return { academyRef: req.academyRef, ...saved, email: maskEmail(saved.email) };
    }),
);

/** `GET /oversight/licences/:academyRef/contact`: the contact, masked. */
export const getHandshakeLicenceContact = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/oversight/licences/:academyRef/contact",
    tags: ["authority"],
  },
  async ({ academyRef }: { academyRef: string }): Promise<LicenceContactResponse> =>
    guard(async () => {
      const a = licenceKeeper();
      const notFound = () =>
        coded.notFound("oversight_no_licence_yet", "No contact is kept for this licence.");
      if (!isAcademyRef(academyRef)) throw notFound();
      const orm = await getOrm();
      const c = await withGlobal(orm, (em) =>
        readLicenceContact(em, a.authority.authorityID, academyRef),
      );
      if (!c) throw notFound();
      return { academyRef, ...c, email: maskEmail(c.email) };
    }),
);

// --- the academy's own app ----------------------------------------------------------------------

/**
 * `POST /inspections/handshake/confirm`: the academy's person on duty types the code on the inspector's
 * phone. The academy is the session's active one (never a parameter); the role must hold
 * `inspections.confirm`; an operator in a support session cannot confirm for the academy.
 */
export const confirmInspectionHandshake = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/inspections/handshake/confirm",
    sensitive: true,
  },
  async (req: ConfirmHandshakeRequest): Promise<HandshakeConfirmationResponse> =>
    guard(async () => {
      const a = tenantCaller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "missing_permission",
          "A support session cannot confirm a visit.",
        );
      if (!holdsAsStaff(a, "inspections.confirm"))
        throw coded.permissionDenied(
          "missing_permission",
          "Your role cannot confirm an inspector.",
        );
      if (typeof req.code !== "string" || req.code.length > 32)
        throw coded.permissionDenied("oversight_code_invalid", "That code does not work.");
      const representative = representativeFrom(req.representative);
      const key = handshakeKey();
      const orm = await getOrm();
      const r = await withGlobal(orm, (em) =>
        confirmInApp(em, key, now(), {
          academyTenantUuid: fromPublicId("tenant", a.tenantID),
          userId: a.userID,
          code: req.code,
          representative,
        }),
      );
      const out = confirmedOrThrow(r);
      info("inspection handshake confirmed", { handshakeId: out.handshakeId, via: "academy_app" });
      return out;
    }),
);

// --- the public page ----------------------------------------------------------------------------

/**
 * `POST /oversight/handshakes/public/code`: sends a one-time code to the contact on the licence. The
 * same answer for every token, known or not, so the page reveals nothing before the code.
 */
export const requestHandshakeContactCode = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/oversight/handshakes/public/code",
    sensitive: true,
  },
  async (req: RequestContactCodeRequest): Promise<ContactCodeRequestedResponse> =>
    guard(async () => {
      const answer = { sent: true as const, retryAfterSeconds: CONTACT_CODE_RETRY_SECONDS };
      if (!isTokenShape(req.token)) return answer;
      const key = handshakeKey();
      const orm = await getOrm();
      const send = await withGlobal(orm, (em) => issueContactCode(em, key, now(), req.token));
      if (send) await sendContactCode(send);
      return answer;
    }),
);

/**
 * `POST /oversight/handshakes/public/confirm`: confirms with the licence contact's code. The token is
 * spent on success; every failure is `oversight_code_invalid`; the fifth wrong code locks it.
 */
export const completePublicHandshake = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/oversight/handshakes/public/confirm",
    sensitive: true,
  },
  async (req: CompletePublicHandshakeRequest): Promise<HandshakeConfirmationResponse> =>
    guard(async () => {
      if (!isTokenShape(req.token) || typeof req.code !== "string" || req.code.length > 32)
        throw coded.permissionDenied("oversight_code_invalid", "That code does not work.");
      const representative = representativeFrom(req.representative);
      const key = handshakeKey();
      const orm = await getOrm();
      const r = await withGlobal(orm, (em) =>
        completePublic(em, key, now(), { token: req.token, code: req.code, representative }),
      );
      const out = confirmedOrThrow(r);
      info("inspection handshake confirmed", {
        handshakeId: out.handshakeId,
        via: "licence_contact",
      });
      return out;
    }),
);
