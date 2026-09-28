/**
 * The fixture adapter's Documents & e-signature module, on top of M2's document records
 * (`world.documents`, shared by reference with the athletes module):
 *
 * - file slots (`StoredFile`, a local object URL until storage exists) on any record;
 * - the verification queue: verify goes through M2's own `verifyDocument` (late-bound
 *   client), reject is this module's `rejectDocument` (reason → family, audited);
 * - expiry reminders (30 / 14 / 7 / 0 days) — the daily job, runnable on demand;
 * - the template library and e-signature requests: typed name + drawn SVG signature,
 *   timestamp, signer and a SHA-256 of the exact text (template version + athlete +
 *   signer). Every signature is audited; a signed request is immutable.
 */
import { hashClientHint, sha256Hex } from "@academorix/audit";
import {
  checkCanSign,
  checkReviewDecision,
  daysBetween,
  DOCUMENT_TYPES,
  documentReviewState,
  documentStatus,
  dueExpiryReminder,
  effectiveSignatureStatus,
  expiryReminderIntents,
  fillTemplate,
  maskDocumentNumber,
  notificationIntent,
  orderGuardians,
  signatureValidUntil,
  signingCanonical,
  sortReviewQueue,
  validateFile,
  validateRejectionReason,
  validateSignature,
  validateTemplate,
  type AthleteDocument,
  type DocumentTemplate,
  type Id,
  type IsoDate,
  type NotificationIntent,
  type SignatureRequest,
  type StoredFile,
  type User,
} from "@academorix/domain";
import { roleCan } from "@academorix/iam";

import type { AcademorixClient } from "../client";
import type {
  DocumentQueue,
  DocumentsApi,
  FamilyDocuments,
  QueueDocument,
  SignableDocument,
  SignatureRequestView,
  TemplateView,
} from "../documents";
import { ApiError } from "../errors";
import { auditSnapshot, type RecordAudit } from "./audit";
import type { World } from "./world";

export interface DocumentsModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  emit?: (intent: NotificationIntent) => unknown;
  userName: (id: string) => string;
  childIds: (u: User) => Set<string>;
  /** Late-bound: verifying goes through M2's own `verifyDocument`. */
  client: () => AcademorixClient;
}

type Methods = Pick<DocumentsApi, keyof DocumentsApi>;

/** Fixture-only salt for the device hint hash. Not a secret — the service uses `secret("AuditHashPepper")`. */
const FIXTURE_DEVICE_SALT = "fixture-signature-device";

export function documentsModule(ctx: DocumentsModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const audit: RecordAudit = ctx.recordAudit ?? ((() => ({})) as unknown as RecordAudit);
  const outbox: NotificationIntent[] = [];
  const send = (xs: readonly NotificationIntent[]) => {
    for (const i of xs) {
      outbox.push(i);
      ctx.emit?.(i);
    }
  };
  const nowIso = () => now().toISOString();
  const today = (): IsoDate => nowIso().slice(0, 10);

  // --- state ------------------------------------------------------------------------------
  const files = new Map<string, StoredFile>();
  const remindersSent = new Map<string, number[]>();
  /** Every version of every template (signed requests point at their version). */
  const versions: DocumentTemplate[] = [];
  const requests: SignatureRequest[] = [];
  let seq = 0;
  const nid = <K extends "file" | "documentTemplate" | "signatureRequest">(
    p: "fil" | "dtp" | "sgr",
  ) => `${p}_${(++seq).toString(36).padStart(4, "0")}` as Id<K>;

  // --- people + permissions ---------------------------------------------------------------
  const consoleRole = (u: Pick<User, "id">) => world.consoleRoles.get(u.id) ?? null;
  const can = (u: User, p: Parameters<typeof roleCan>[1]) => roleCan(consoleRole(u), p);
  const isGuardianOf = (u: User, athleteId: string) => ctx.childIds(u).has(athleteId);
  const athlete = (id: string) => world.athletes.find((a) => a.id === id);
  const athleteName = (id: string) => {
    const a = athlete(id);
    return a ? `${a.firstName} ${a.lastName}` : "Athlete";
  };
  const guardianIds = (athleteId: string) =>
    orderGuardians(world.guardians.filter((g) => g.athleteId === athleteId)).map((g) => g.userId);
  const documentOr404 = (id: string) => {
    const d = world.documents.find((x) => x.id === id);
    if (!d) throw new ApiError("not_found", "Document not found");
    return d;
  };

  // --- views ------------------------------------------------------------------------------
  function queueView(d: AthleteDocument, u: User): QueueDocument {
    const { number, ...rest } = d;
    const staff = can(u, "documents.manage");
    return {
      ...rest,
      typeLabel: DOCUMENT_TYPES[d.type].label,
      numberMasked: maskDocumentNumber(number),
      status: documentStatus(d, today()),
      daysToExpiry: d.expiresOn ? daysBetween(today(), d.expiresOn) : null,
      uploadedByName: ctx.userName(d.uploadedBy),
      verifiedByName: d.verifiedBy ? ctx.userName(d.verifiedBy) : null,
      canEdit: staff || (isGuardianOf(u, d.athleteId) && d.verifiedAt === null),
      athleteName: athleteName(d.athleteId),
      state: documentReviewState(d),
      rejection: d.rejection ?? null,
      rejectedByName: d.rejection ? ctx.userName(d.rejection.rejectedBy) : null,
      file: d.fileId ? (files.get(d.fileId) ?? null) : null,
      remindersSent: remindersSent.get(d.id) ?? [],
    };
  }

  const currentVersion = (id: string) =>
    versions.filter((t) => t.id === id).sort((a, b) => b.version - a.version)[0];
  const templateOr404 = (id: string) => {
    const t = currentVersion(id);
    if (!t) throw new ApiError("not_found", "Template not found");
    return t;
  };
  const versionOf = (id: string, version: number) =>
    versions.find((t) => t.id === id && t.version === version) ?? templateOr404(id);

  function templateView(t: DocumentTemplate, u: User): TemplateView {
    const rs = requests.filter((r) => r.templateId === t.id && r.templateVersion === t.version);
    return {
      ...t,
      updatedByName: ctx.userName(t.updatedBy),
      stats: {
        sent: rs.length,
        signed: rs.filter((r) => r.status === "signed").length,
        pending: rs.filter((r) => effectiveSignatureStatus(r, today()) === "pending").length,
      },
      canEdit: can(u, "documents.templates.manage"),
    };
  }

  const filledText = (r: SignatureRequest) =>
    fillTemplate(versionOf(r.templateId, r.templateVersion).body, {
      athlete: athleteName(r.athleteId),
      academy: world.tenant.name,
    });
  const hashFor = (r: SignatureRequest, signerUserId: string) =>
    sha256Hex(
      signingCanonical({
        templateId: r.templateId,
        version: r.templateVersion,
        filledBody: filledText(r),
        athleteId: r.athleteId,
        signerUserId,
      }),
    );

  function requestView(r: SignatureRequest, u: User): SignatureRequestView {
    const t = versionOf(r.templateId, r.templateVersion);
    const { signature, ...rest } = r;
    return {
      ...rest,
      templateTitle: t.title,
      templateKind: t.kind,
      athleteName: athleteName(r.athleteId),
      signerNames: r.signerUserIds.map((id) => ctx.userName(id)),
      requestedByName: ctx.userName(r.requestedBy),
      effectiveStatus: effectiveSignatureStatus(r, today()),
      signature: signature
        ? {
            signerName: ctx.userName(signature.signerUserId),
            typedName: signature.typedName,
            drawnSvgPath: signature.drawnSvgPath,
            signedAt: signature.signedAt,
            documentHash: signature.documentHash,
          }
        : null,
      signBlocked: checkCanSign(r, u.id, today()),
      canCancel: r.status === "pending" && can(u, "documents.signatures.send"),
    };
  }

  const canSeeRequest = (r: SignatureRequest, u: User) =>
    r.signerUserIds.includes(u.id) ||
    isGuardianOf(u, r.athleteId) ||
    can(u, "documents.signatures.send") ||
    can(u, "documents.manage");
  const requestOr404 = (id: string, u: User) => {
    const r = requests.find((x) => x.id === id);
    if (!r || !canSeeRequest(r, u)) throw new ApiError("not_found", "Form not found");
    return r;
  };

  // --- core writes (also used by the seed) -----------------------------------------------
  function saveTemplate(
    draft: Omit<DocumentTemplate, "id" | "version" | "updatedAt" | "updatedBy" | "status"> & {
      status?: DocumentTemplate["status"];
    },
    by: Id<"user">,
    id?: string,
  ): DocumentTemplate {
    const prev = id ? templateOr404(id) : null;
    const next: DocumentTemplate = {
      id: (prev?.id ?? nid<"documentTemplate">("dtp")) as Id<"documentTemplate">,
      kind: draft.kind,
      title: draft.title.trim(),
      body: draft.body.trim(),
      validForMonths: draft.validForMonths,
      requiredForRegistration: draft.requiredForRegistration,
      status: draft.status ?? prev?.status ?? "active",
      version: prev
        ? prev.version +
          (prev.body !== draft.body.trim() || prev.title !== draft.title.trim() ? 1 : 0)
        : 1,
      updatedBy: by,
      updatedAt: nowIso(),
    };
    if (prev && next.version === prev.version) Object.assign(prev, next);
    else versions.push(next);
    return next;
  }

  function createRequest(
    t: DocumentTemplate,
    athleteId: Id<"athlete">,
    by: Id<"user">,
    dueOn: IsoDate | null,
    at = nowIso(),
  ): SignatureRequest {
    const r: SignatureRequest = {
      id: nid<"signatureRequest">("sgr"),
      templateId: t.id,
      templateVersion: t.version,
      athleteId,
      signerUserIds: guardianIds(athleteId),
      status: "pending",
      requestedBy: by,
      requestedAt: at,
      dueOn,
      signature: null,
      declineReason: null,
      validUntil: null,
    };
    requests.push(r);
    return r;
  }

  function sign(
    r: SignatureRequest,
    signer: User,
    typedName: string,
    path: string,
    deviceHint: string | null,
    at = nowIso(),
  ) {
    const t = versionOf(r.templateId, r.templateVersion);
    r.signature = {
      signerUserId: signer.id,
      typedName: typedName.trim(),
      drawnSvgPath: path.trim(),
      signedAt: at,
      documentHash: hashFor(r, signer.id),
      deviceHash: hashClientHint(deviceHint, FIXTURE_DEVICE_SALT),
      file: null,
    };
    r.status = "signed";
    r.validUntil = signatureValidUntil(at, t.validForMonths);
  }

  // --- seed -------------------------------------------------------------------------------
  {
    const owner = ([...world.consoleRoles].find(([, r]) => r === "owner")?.[0] ??
      "usr_reem") as Id<"user">;
    const waiver = saveTemplate(
      {
        kind: "waiver",
        title: "Participation waiver",
        body:
          "I confirm that {athlete} is fit to take part in training, matches and events run by {academy}.\n\n" +
          "I understand that sport carries a risk of injury. {academy} follows its safeguarding, first-aid and ratio policies at every session, and I will tell the academy about any change to {athlete}'s health.\n\n" +
          "In an emergency I consent to the academy seeking medical treatment for {athlete} if I cannot be reached.",
        validForMonths: 12,
        requiredForRegistration: true,
      },
      owner,
    );
    const media = saveTemplate(
      {
        kind: "consent",
        title: "Photo & media consent",
        body:
          "I consent to {academy} taking photos and video of {athlete} during sessions for coaching review.\n\n" +
          "Images are only published on the academy's channels with first name only, never with school or address, and I can withdraw this consent at any time in the app.",
        validForMonths: null,
        requiredForRegistration: false,
      },
      owner,
    );
    saveTemplate(
      {
        kind: "policy",
        title: "Code of conduct (families)",
        body:
          "As a parent or guardian at {academy} I will encourage {athlete} and every player, respect coaches' and officials' decisions, and keep touchline comments positive.\n\n" +
          "I understand that repeated breaches may lead to being asked to leave a session.",
        validForMonths: 12,
        requiredForRegistration: true,
      },
      owner,
    );
    const saraKids = world.guardians.filter((g) => g.userId === "usr_sara").map((g) => g.athleteId);
    const sara = world.users.find((u) => u.id === "usr_sara");
    const at = (daysAgo: number) => new Date(now().getTime() - daysAgo * 86_400_000).toISOString();
    if (sara && saraKids[0]) {
      const r = createRequest(waiver, saraKids[0], owner, null, at(20));
      sign(
        r,
        sara,
        `${sara.firstName} ${sara.lastName}`,
        "M12 64 C30 20 44 20 52 58 S74 90 88 40 L104 52 L126 30 L150 60 L170 44",
        "iOS · iPhone",
        at(19),
      );
    }
    for (const id of saraKids.slice(1)) createRequest(waiver, id, owner, null, at(2));
    const khalidKid = world.guardians.find((g) => g.userId === "usr_khalid")?.athleteId;
    if (khalidKid) createRequest(media, khalidKid, owner, today(), at(1));
  }

  const requireReviewer = (u: User) => {
    if (!can(u, "documents.manage"))
      throw new ApiError("permission_denied", "Your role can't review documents");
  };

  const methods: Methods = {
    documentQueue: (q = {}) =>
      run(() => {
        const u = currentUser();
        requireReviewer(u);
        const t = today();
        const all = world.documents
          .filter((d) => athlete(d.athleteId)?.status !== "archived")
          .map((d) => queueView(d, u));
        let rows = all;
        if (q.athleteId) rows = rows.filter((d) => d.athleteId === q.athleteId);
        if (q.state && q.state !== "all") rows = rows.filter((d) => d.state === q.state);
        if (q.expiring) rows = rows.filter((d) => d.status !== "valid");
        return {
          rows: sortReviewQueue(rows, t),
          counts: {
            pending: all.filter((d) => d.state === "pending").length,
            rejected: all.filter((d) => d.state === "rejected").length,
            verified: all.filter((d) => d.state === "verified").length,
            expiring: all.filter((d) => d.status === "expiring").length,
            expired: all.filter((d) => d.status === "expired").length,
          },
          canReview: true,
        } satisfies DocumentQueue;
      }),

    rejectDocument: (input) =>
      idempotent("rejectDocument", input.idempotencyKey, () => {
        const u = currentUser();
        requireReviewer(u);
        const d = documentOr404(input.documentId);
        const blocked = checkReviewDecision(d, "reject");
        if (blocked) throw new ApiError("failed_precondition", blocked);
        const why = validateRejectionReason(input.reason);
        if (why) throw new ApiError("invalid_argument", why);
        const before = { state: documentReviewState(d), reason: d.rejection?.reason ?? null };
        d.rejection = { rejectedBy: u.id, rejectedAt: nowIso(), reason: input.reason.trim() };
        audit({
          action: "document.rejected",
          target: { type: "document", id: d.id, label: null, athleteId: d.athleteId },
          before,
          after: { state: "rejected", reason: d.rejection.reason },
          reason: d.rejection.reason,
          idempotencyKey: input.idempotencyKey,
        });
        const first = athlete(d.athleteId)?.firstName ?? "Your child";
        send(
          guardianIds(d.athleteId).map((recipientUserId) =>
            notificationIntent("documents", "document_rejected", {
              dedupeKey: `document_rejected:${d.id}:${d.rejection!.rejectedAt}:${recipientUserId}`,
              recipientUserId,
              athleteId: d.athleteId,
              title: `${first}'s ${DOCUMENT_TYPES[d.type].label.toLowerCase()} needs a new copy`,
              body: d.rejection!.reason,
              createdAt: nowIso(),
              data: { documentId: d.id, athleteId: d.athleteId },
            }),
          ),
        );
        return queueView(d, u);
      }),

    attachDocumentFile: (input) =>
      idempotent("attachDocumentFile", input.idempotencyKey, () => {
        const u = currentUser();
        const d = documentOr404(input.documentId);
        const staff = can(u, "documents.manage");
        if (!staff && !isGuardianOf(u, d.athleteId))
          throw new ApiError("not_found", "Document not found");
        if (!staff && d.verifiedAt)
          throw new ApiError(
            "failed_precondition",
            "This document is verified — ask the academy to replace it",
          );
        const why = validateFile(input.file);
        if (why) throw new ApiError("invalid_argument", why);
        const f: StoredFile = {
          id: nid<"file">("fil"),
          name: input.file.name.trim(),
          mime: input.file.mime,
          sizeBytes: input.file.sizeBytes,
          sha256: input.file.sha256 ?? null,
          storage: "local",
          url: input.file.url ?? null,
          uploadedBy: u.id,
          uploadedAt: nowIso(),
        };
        files.set(f.id, f);
        const before = auditSnapshot({ fileId: d.fileId, state: documentReviewState(d) });
        d.fileId = f.id;
        d.rejection = null;
        if (d.verifiedAt) {
          d.verifiedAt = null;
          d.verifiedBy = null;
        }
        audit({
          action: "document.file_attached",
          target: { type: "document", id: d.id, label: null, athleteId: d.athleteId },
          before,
          after: { fileId: f.id, state: documentReviewState(d), sha256: f.sha256 },
          idempotencyKey: input.idempotencyKey,
        });
        return queueView(d, u);
      }),

    myDocuments: () =>
      run(() => {
        const u = currentUser();
        const kids = [...ctx.childIds(u)];
        const children = kids.map((id) => ({
          athleteId: id as Id<"athlete">,
          name: athleteName(id),
          documents: world.documents.filter((d) => d.athleteId === id).map((d) => queueView(d, u)),
        }));
        const signatures = requests
          .filter((r) => r.signerUserIds.includes(u.id) && r.status !== "cancelled")
          .map((r) => requestView(r, u))
          .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
        return {
          children,
          signatures,
          actionCount:
            children.flatMap((c) => c.documents).filter((d) => d.state === "rejected").length +
            signatures.filter((s) => s.effectiveStatus === "pending").length,
        } satisfies FamilyDocuments;
      }),

    runExpiryReminders: (input) =>
      idempotent("runExpiryReminders", input.idempotencyKey, () => {
        const u = currentUser();
        requireReviewer(u);
        let sent = 0;
        let docs = 0;
        for (const d of world.documents) {
          const a = athlete(d.athleteId);
          if (!a || a.status === "archived") continue;
          const prior = remindersSent.get(d.id) ?? [];
          const due = dueExpiryReminder(d.expiresOn, today(), prior);
          if (due === null || !d.expiresOn) continue;
          const intents = expiryReminderIntents({
            documentId: d.id,
            athleteId: d.athleteId,
            athleteFirstName: a.firstName,
            documentLabel: d.label ?? DOCUMENT_TYPES[d.type].label,
            expiresOn: d.expiresOn,
            threshold: due,
            guardianUserIds: guardianIds(d.athleteId),
            at: nowIso(),
          });
          send(intents);
          remindersSent.set(d.id, [...prior, due]);
          sent += intents.length;
          docs++;
        }
        return { sent, documents: docs };
      }),

    documentTemplates: (q = {}) =>
      run(() => {
        const u = currentUser();
        if (
          !can(u, "documents.signatures.send") &&
          !can(u, "documents.templates.manage") &&
          !can(u, "documents.manage")
        )
          throw new ApiError("permission_denied", "Your role can't see form templates");
        const ids = [...new Set(versions.map((t) => t.id))];
        return ids
          .map((id) => currentVersion(id)!)
          .filter((t) => q.includeArchived || t.status === "active")
          .map((t) => templateView(t, u))
          .sort((a, b) => a.title.localeCompare(b.title));
      }),

    saveDocumentTemplate: (input) =>
      idempotent("saveDocumentTemplate", input.idempotencyKey, () => {
        const u = currentUser();
        if (!can(u, "documents.templates.manage"))
          throw new ApiError(
            "permission_denied",
            "Only owners, admins and branch managers edit form templates",
          );
        const why = validateTemplate(input);
        if (why) throw new ApiError("invalid_argument", why);
        const before = input.templateId ? auditSnapshot(templateOr404(input.templateId)) : null;
        const t = saveTemplate(
          {
            kind: input.kind,
            title: input.title,
            body: input.body,
            validForMonths: input.validForMonths,
            requiredForRegistration: input.requiredForRegistration,
            ...(input.status ? { status: input.status } : {}),
          },
          u.id,
          input.templateId,
        );
        audit({
          action: "document_template.saved",
          target: { type: "document_template", id: t.id, label: t.title },
          before,
          after: t,
          ignore: ["updatedBy"],
          idempotencyKey: input.idempotencyKey,
        });
        return templateView(t, u);
      }),

    sendForSignature: (input) =>
      idempotent("sendForSignature", input.idempotencyKey, () => {
        const u = currentUser();
        if (!can(u, "documents.signatures.send"))
          throw new ApiError("permission_denied", "Your role can't send forms for signature");
        const t = templateOr404(input.templateId);
        if (t.status !== "active")
          throw new ApiError("failed_precondition", "This template is archived");
        if (input.athleteIds.length === 0)
          throw new ApiError("invalid_argument", "Choose at least one athlete");
        if (input.athleteIds.length > 200)
          throw new ApiError("invalid_argument", "At most 200 athletes at a time");
        if (input.dueOn && input.dueOn < today())
          throw new ApiError("invalid_argument", "The due date can't be in the past");
        const sent: SignatureRequestView[] = [];
        const skipped: { athleteId: Id<"athlete">; reason: string }[] = [];
        for (const athleteId of input.athleteIds) {
          const a = athlete(athleteId);
          if (!a || a.status === "archived") {
            skipped.push({ athleteId, reason: "Athlete not found" });
            continue;
          }
          if (guardianIds(athleteId).length === 0) {
            skipped.push({ athleteId, reason: "No guardian on record to sign" });
            continue;
          }
          const live = requests.find(
            (r) =>
              r.templateId === t.id &&
              r.templateVersion === t.version &&
              r.athleteId === athleteId &&
              ["pending", "signed"].includes(effectiveSignatureStatus(r, today())),
          );
          if (live) {
            skipped.push({
              athleteId,
              reason: live.status === "signed" ? "Already signed" : "Already waiting to sign",
            });
            continue;
          }
          const r = createRequest(t, athleteId, u.id, input.dueOn ?? null);
          audit({
            action: "signature_request.sent",
            target: { type: "signature_request", id: r.id, label: t.title, athleteId },
            after: {
              templateId: t.id,
              version: t.version,
              signers: r.signerUserIds.length,
              dueOn: r.dueOn,
            },
            idempotencyKey: input.idempotencyKey,
          });
          send(
            r.signerUserIds.map((recipientUserId) =>
              notificationIntent("documents", "signature_requested", {
                dedupeKey: `signature_requested:${r.id}:${recipientUserId}`,
                recipientUserId,
                athleteId,
                title: `Please sign: ${t.title}`,
                body: `For ${a.firstName}${r.dueOn ? ` · by ${r.dueOn}` : ""}`,
                createdAt: nowIso(),
                data: { requestId: r.id, athleteId },
              }),
            ),
          );
          sent.push(requestView(r, u));
        }
        return { sent, skipped };
      }),

    signatureRequests: (q = {}) =>
      run(() => {
        const u = currentUser();
        let rows = requests.filter((r) => canSeeRequest(r, u));
        if (q.athleteId) rows = rows.filter((r) => r.athleteId === q.athleteId);
        if (q.templateId) rows = rows.filter((r) => r.templateId === q.templateId);
        const views = rows.map((r) => requestView(r, u));
        return (
          q.status && q.status !== "all"
            ? views.filter((v) => v.effectiveStatus === q.status)
            : views
        ).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      }),

    signatureRequest: (id) =>
      run(() => {
        const u = currentUser();
        const r = requestOr404(id, u);
        const signerId =
          r.signature?.signerUserId ?? (r.signerUserIds.includes(u.id) ? u.id : r.signerUserIds[0]);
        const me = world.users.find((x) => x.id === u.id);
        return {
          ...requestView(r, u),
          text: filledText(r),
          documentHash: r.signature?.documentHash ?? (signerId ? hashFor(r, signerId) : ""),
          signerName:
            r.signerUserIds.includes(u.id) && me
              ? { firstName: me.firstName, lastName: me.lastName }
              : null,
        } satisfies SignableDocument;
      }),

    signDocument: (input) =>
      idempotent("signDocument", input.idempotencyKey, () => {
        const u = currentUser();
        const r = requestOr404(input.requestId, u);
        const blocked = checkCanSign(r, u.id, today());
        if (blocked) throw new ApiError("failed_precondition", blocked);
        const why = validateSignature({
          typedName: input.typedName,
          drawnSvgPath: input.drawnSvgPath,
          signerName: { firstName: u.firstName, lastName: u.lastName },
          agreed: input.agreed,
        });
        if (why) throw new ApiError("invalid_argument", why);
        sign(r, u, input.typedName, input.drawnSvgPath, input.deviceHint ?? null);
        audit({
          action: "signature_request.signed",
          target: {
            type: "signature_request",
            id: r.id,
            label: versionOf(r.templateId, r.templateVersion).title,
            athleteId: r.athleteId,
          },
          before: { status: "pending" },
          after: {
            status: "signed",
            signer: u.id,
            typedName: r.signature!.typedName,
            signedAt: r.signature!.signedAt,
            documentHash: r.signature!.documentHash,
            templateVersion: r.templateVersion,
          },
          idempotencyKey: input.idempotencyKey,
        });
        return requestView(r, u);
      }),

    declineSignature: (input) =>
      idempotent("declineSignature", input.idempotencyKey, () => {
        const u = currentUser();
        const r = requestOr404(input.requestId, u);
        const blocked = checkCanSign(r, u.id, today());
        if (blocked) throw new ApiError("failed_precondition", blocked);
        if (input.reason.trim().length < 3)
          throw new ApiError("invalid_argument", "Tell the academy why");
        r.status = "declined";
        r.declineReason = input.reason.trim();
        audit({
          action: "signature_request.declined",
          target: { type: "signature_request", id: r.id, label: null, athleteId: r.athleteId },
          before: { status: "pending" },
          after: { status: "declined" },
          reason: r.declineReason,
          idempotencyKey: input.idempotencyKey,
        });
        return requestView(r, u);
      }),

    cancelSignatureRequest: (input) =>
      idempotent("cancelSignatureRequest", input.idempotencyKey, () => {
        const u = currentUser();
        if (!can(u, "documents.signatures.send"))
          throw new ApiError("permission_denied", "Your role can't cancel signature requests");
        const r = requestOr404(input.requestId, u);
        if (r.status !== "pending")
          throw new ApiError("failed_precondition", "Only a pending request can be cancelled");
        r.status = "cancelled";
        audit({
          action: "signature_request.cancelled",
          target: { type: "signature_request", id: r.id, label: null, athleteId: r.athleteId },
          before: { status: "pending" },
          after: { status: "cancelled" },
          idempotencyKey: input.idempotencyKey,
        });
        return requestView(r, u);
      }),
  };

  return {
    methods,
    /** Test hook: every intent this module emitted. */
    intents: () => outbox as readonly NotificationIntent[],
  };
}

export type DocumentsModule = ReturnType<typeof documentsModule>;
