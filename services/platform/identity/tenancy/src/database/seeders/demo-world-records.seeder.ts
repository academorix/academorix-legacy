import { createHash } from "node:crypto";
import { errorCodeOf, type ErrorCode } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { info } from "encore.dev/log";
import {
  activity,
  commerce,
  player_development as development,
  documents,
  files,
  medical,
  notifications,
  people,
  safety,
  studio,
  tenancy,
} from "~encore/clients";

import {
  demoDocumentFileName,
  renderDemoDocumentPdf,
  type DemoDocumentKind,
} from "#lib/seed/demo-pdf";
import { DEMO_ELIGIBILITY_GAPS } from "#lib/seed/demo-world";
import { DEMO_RPC_LIMIT, mapLimit } from "#lib/seed/map-limit";
import { castOf, portraitSlug, readBrandPlaceholder, readPortrait } from "#lib/seed/portraits";
import type { AdminAthleteRowWire } from "../../../../../../academorix/academy/people/src/modules/people/functions/wire.function";
import { blockRunner, type DemoAreaSeed, type DemoSeedContext } from "./demo-world-context.seeder";

/*
 * Demo world — records area (tenancy/demo-run.ts runs it for Elite last, after care): what a
 * pilot academy's screens need so nothing shows an empty or broken state.
 *
 *   people + files + documents   every placed athlete's proof of identity (birth certificate,
 *                passport or Emirates ID) and medical form — records added and verified by the
 *                front desk, each with a real file: a small, watermarked, obviously fictional PDF
 *                (platform/service-kit/seed/demo-pdf.ts) uploaded through the apps' path (requestUpload → the bytes
 *                for its upload token → completeUpload → attachDocumentFile), so signed URLs work.
 *                A few medical forms wait in the verification queue.
 *   medical      a pre-participation clearance per athlete (Noor) → eligibility's medical check;
 *                then the daily clearance job (the expired one lapses → clearance_reminders)
 *   (left NOT eligible on purpose: DEMO_ELIGIBILITY_GAPS — an expired medical form, a missing
 *    proof of identity, an expired clearance)
 *   documents    a code-of-conduct waiver sent to every family; most guardians e-sign it, a few
 *                (Sara included) still have it to sign
 *   safety       guardians' names on their children's pickup lists (directory sync), and one or
 *                two named pickup people per family (other parent, grandparent, driver, nanny)
 *                with a portrait as the photo when one exists
 *   development  card photos from the portraits (platform/service-kit/seed/portraits.ts), when the files exist and
 *                photo consent is given
 *   commerce     membership invoices: most paid by transfer, some overdue, the rest open
 *   notifications  an in-app inbox for every guardian and coach
 *
 * Every block checks what is already there and uses stable idempotency keys: a rerun adds
 * nothing. Names, numbers and documents are invented.
 *
 * Where no virus scanner is configured (`files.uploadsAvailable`, ACA-2222) every file step is
 * skipped and counted (logged, and in the summary): pickup people keep no photo, documents no
 * file, no card or staff photo or studio prop is made. A rerun once a scanner exists adds them.
 */

type Caller = { authData: DemoSeedContext["owner"]["authData"] };

const DAY = 86_400_000;

/** A stable 0..1 per (string, salt). */
function hash01(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}
/** A stable n-digit string per (string, salt). */
const digits = (s: string, n: number, salt = 0) =>
  String(Math.floor(hash01(s, salt) * 10 ** n)).padStart(n, "0");

const IDENTITY_TYPES = new Set(["passport", "national_id", "birth_certificate"]);

/**
 * Upload bytes the way the apps do: `requestUpload`, the bytes against its single-use upload
 * token (server-side, files.seedDemoUpload), then `completeUpload` (the object must exist with the
 * declared size). Returns the file id (`fil_…`).
 */
async function upload(
  ctx: DemoSeedContext,
  as: Caller,
  key: string,
  f: { purpose: string; name: string; mime: string; bytes: Uint8Array },
): Promise<string> {
  const sha256 = createHash("sha256").update(f.bytes).digest("hex");
  const r = await files.requestUpload(
    {
      idempotencyKey: ctx.key("file", key),
      purpose: f.purpose,
      name: f.name,
      mime: f.mime,
      sizeBytes: f.bytes.length,
      sha256,
    },
    as,
  );
  if (r.file.status === "pending" && r.uploadUrl) {
    await files.seedDemoUpload({
      uploadUrl: r.uploadUrl,
      mime: f.mime,
      base64: Buffer.from(f.bytes).toString("base64"),
    });
    await files.completeUpload(
      { idempotencyKey: ctx.key("file-done", key), fileId: r.file.id },
      as,
    );
  }
  return r.file.id;
}

/**
 * Waits for the virus scan to mark an uploaded file clean; readers refuse it before. Locally the
 * scanner answers at once; in the cloud GuardDuty's verdict is read by the files sweeper, which
 * can take a few minutes (the download path allows three), so this waits up to five.
 */
async function waitClean(as: Caller, fileId: string, what: string): Promise<void> {
  const deadline = Date.now() + 5 * 60_000;
  let status = "";
  for (;;) {
    status = (await files.fileInfo({ fileIds: [fileId] }, as)).files[0]?.status ?? "";
    if (status === "clean") return;
    // A verdict other than clean will not change by waiting.
    if (status === "infected" || status === "unscannable") break;
    if (Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`${what} is still ${status || "unknown"}`);
}

/**
 * Retries `run` while it answers `code` (a "not ready yet" precondition, e.g. a photo whose
 * thumbnail is made just after the scan passes), for up to two minutes.
 */
async function retryWhile<T>(code: ErrorCode, run: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 2 * 60_000;
  for (;;) {
    try {
      return await run();
    } catch (e) {
      const notReady = e instanceof APIError && errorCodeOf(e.details) === code;
      if (!notReady || Date.now() >= deadline) throw e;
      await new Promise((r) => setTimeout(r, 3_000));
    }
  }
}

export const seedRecords: DemoAreaSeed = async (ctx) => {
  const { block, done, failures } = blockRunner(ctx, "records", { format: (n, r) => `${n}: ${r}` });
  const root = ctx.rootPath;
  const owner = ctx.as("reem@elite.academy", [["owner", root]]);
  const hessa = ctx.as("hessa@elite.academy", [["front_desk", root]]);
  const noor = ctx.as("noor@elite.academy", [["medical", root]]);
  const karim = ctx.as("karim@elite.academy", [["finance", root]]);
  const guardian = (email: string) => ctx.as(email, [["guardian", root]]);
  const day = (d: number) => new Date(ctx.now.getTime() + d * DAY).toISOString().slice(0, 10);
  const world = ctx.world;
  // ACA-2222: where no scanner is configured (staging-gcp until its scanner is deployed) uploads
  // are refused up front, so the file steps are skipped and counted instead of failing the area.
  const uploads = (await files.uploadsAvailable()).available;
  let filesSkipped = 0;

  // --- the academy's athletes (the console list: guardians, teams, eligibility) -------------------
  const rows: AdminAthleteRowWire[] = [];
  for (let cursor: string | undefined, i = 0; i < 20; i++) {
    const page = await people.listAthletes({ limit: 100, ...(cursor ? { cursor } : {}) }, owner);
    rows.push(...page.items);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  const placed = rows.filter((r) => r.teams.length > 0 && r.athlete.status !== "archived");
  /** The demo world's seed key of an athlete (same name and date of birth), if it is one. */
  const seedKeyOf = (r: AdminAthleteRowWire) =>
    world.athletes.find(
      (w) =>
        w.firstName === r.athlete.firstName &&
        w.lastName === r.athlete.lastName &&
        w.dateOfBirth === r.athlete.dateOfBirth,
    )?.id ?? null;
  const gapOf = (r: AdminAthleteRowWire) => {
    const k = seedKeyOf(r);
    return k ? DEMO_ELIGIBILITY_GAPS[k] : undefined;
  };
  const nameOf = (r: AdminAthleteRowWire) => `${r.athlete.firstName} ${r.athlete.lastName}`;
  const primaryOf = (r: AdminAthleteRowWire) =>
    r.guardians.find((g) => g.isPrimary) ?? r.guardians[0];
  const emailOfUser = new Map<string, string>();
  for (const r of rows) for (const g of r.guardians) emailOfUser.set(g.userId, g.email);

  // --- 1. guardians' names on the pickup lists ----------------------------------------------------
  await block("guardian names", async () => {
    const staffUsers = new Set(
      (await tenancy.adminStaff(owner)).staff.flatMap((s) =>
        s.staff.userId ? [s.staff.userId] : [],
      ),
    );
    const seen = new Set<string>();
    for (const r of rows)
      for (const g of r.guardians) {
        if (seen.has(g.userId) || !g.name.trim()) continue;
        seen.add(g.userId);
        await safety.syncPerson(
          { userId: g.userId, name: g.name, kind: staffUsers.has(g.userId) ? "staff" : "guardian" },
          owner,
        );
      }
    return `${seen.size} guardians named`;
  });

  // --- 2. identity documents + medical forms (records, verified) ------------------------------
  /** The (fictional) number printed on a document — stable per athlete and type. */
  const numberFor = (type: DemoDocumentKind, r: AdminAthleteRowWire) => {
    const id = r.athlete.id;
    const yob = r.athlete.dateOfBirth.slice(0, 4);
    if (type === "passport") return `DM${digits(id, 7, 1)}`;
    if (type === "national_id") return `784-${yob}-${digits(id, 7, 2)}-${digits(id, 1, 3)}`;
    if (type === "birth_certificate") return `BC-${yob}-${digits(id, 6, 4)}`;
    return `PPE-${day(0).slice(0, 4)}-${digits(id, 4, 5)}`;
  };
  const identityTypeOf = (r: AdminAthleteRowWire): DemoDocumentKind =>
    r.age < 10 ? "birth_certificate" : hash01(r.athlete.id, 6) < 0.5 ? "passport" : "national_id";
  let docCount = 0;
  await block("documents", async () => {
    let added = 0;
    for (const r of placed) {
      const gap = gapOf(r);
      const detail = await people.getAthlete({ id: r.athlete.id }, owner);
      docCount += detail.documents.length;
      const types = new Set(detail.documents.map((d) => d.type));
      const wanted: {
        type: DemoDocumentKind;
        issuedOn: string;
        expiresOn: string | null;
        verify: boolean;
      }[] = [];
      if (gap !== "identity_missing" && ![...types].some((t) => IDENTITY_TYPES.has(t))) {
        const type = identityTypeOf(r);
        const dob = r.athlete.dateOfBirth;
        wanted.push(
          type === "birth_certificate"
            ? {
                type,
                issuedOn: new Date(Date.parse(`${dob}T00:00:00Z`) + 12 * DAY)
                  .toISOString()
                  .slice(0, 10),
                expiresOn: null,
                verify: true,
              }
            : {
                type,
                issuedOn: day(-200 - Math.round(hash01(r.athlete.id, 7) * 500)),
                expiresOn: day(type === "passport" ? 1200 : 500),
                verify: true,
              },
        );
      }
      if (!types.has("medical_form")) {
        const issued = -40 - Math.round(hash01(r.athlete.id, 8) * 90);
        wanted.push(
          gap === "medical_form_expired"
            ? { type: "medical_form", issuedOn: day(-420), expiresOn: day(-55), verify: true }
            : {
                type: "medical_form",
                issuedOn: day(issued),
                expiresOn: day(issued + 365),
                // A handful wait in the front desk's verification queue.
                verify: hash01(r.athlete.id, 9) >= 0.12,
              },
        );
      }
      for (const w of wanted) {
        const d = await people.addDocument(
          {
            idempotencyKey: ctx.key("rec-doc", w.type, r.athlete.id),
            athleteId: r.athlete.id,
            type: w.type,
            label: null,
            number: numberFor(w.type, r),
            issuedOn: w.issuedOn,
            expiresOn: w.expiresOn,
          },
          hessa,
        );
        if (w.verify)
          await people.verifyDocument(
            { idempotencyKey: ctx.key("rec-verify", d.id), documentId: d.id },
            hessa,
          );
        added++;
        docCount++;
      }
    }
    return added ? `${added} records` : null;
  });

  // --- 3. the files behind them (documents' read model fills from people's events) -----------
  await block("document files", async () => {
    // Wait for the documents service to mirror people's records (Pub/Sub; usually seconds).
    let queue = (await documents.documentQueue({ state: "all" }, hessa)).rows;
    for (let i = 0; i < 30 && queue.length < docCount; i++) {
      await new Promise((r) => setTimeout(r, 2_000));
      queue = (await documents.documentQueue({ state: "all" }, hessa)).rows;
    }
    const byId = new Map(rows.map((r) => [r.athlete.id, r]));
    const todo = queue.filter(
      (q) =>
        !q.file &&
        byId.has(q.athleteId) &&
        ["passport", "national_id", "birth_certificate", "medical_form"].includes(q.type),
    );
    if (!uploads) {
      filesSkipped += todo.length;
      return null;
    }
    // One at a time, 83 PDFs took 94 s of the block's 120 s and timed out under load (ACA-2089):
    // bounded like every other fan-out of the seed (2 wide on a serving instance, DEMO_RPC_LIMIT
    // on a test box). Each document has its own idempotency keys, so order does not matter.
    await mapLimit(todo, DEMO_RPC_LIMIT, async (q) => {
      const r = byId.get(q.athleteId)!;
      const kind = q.type as DemoDocumentKind;
      const bytes = renderDemoDocumentPdf({
        kind,
        athleteName: nameOf(r),
        dateOfBirth: r.athlete.dateOfBirth,
        gender: r.athlete.gender,
        number: numberFor(kind, r),
        issuedOn: day(0),
        expiresOn: q.expiresOn,
        extra:
          kind === "medical_form"
            ? [
                ["Assessment", "Pre-participation screening — fit to train and compete"],
                ["Notes", r.athlete.medicalNotes ?? "No restrictions"],
              ]
            : undefined,
      });
      const fileId = await upload(ctx, hessa, `doc-${q.id}`, {
        purpose: "document",
        name: demoDocumentFileName(kind, nameOf(r)),
        mime: "application/pdf",
        bytes,
      });
      await documents.attachDocumentFile(
        { idempotencyKey: ctx.key("rec-attach", q.id), documentId: q.id, fileId },
        hessa,
      );
    });
    const attached = todo.length;
    return attached ? `${attached} PDFs uploaded and attached` : null;
  });

  // --- 4. medical clearances (pre-participation, Noor) ----------------------------------------
  await block("clearances", async () => {
    const roster = new Map(
      (await medical.medicalRoster({}, noor)).rows.map((x) => [x.athleteId, x.clearance]),
    );
    let n = 0;
    for (const r of placed) {
      const gap = gapOf(r);
      const have = roster.get(r.athlete.id);
      if (have === "valid" || (gap === "clearance_expired" && have === "expired")) continue;
      const issued = -30 - Math.round(hash01(r.athlete.id, 10) * 100);
      await medical.recordClearance(
        {
          idempotencyKey: ctx.key("rec-clearance", r.athlete.id),
          athleteId: r.athlete.id,
          kind: "pre_participation",
          outcome: "cleared",
          restrictions: null,
          issuedOn: gap === "clearance_expired" ? day(-400) : day(issued),
          expiresOn: gap === "clearance_expired" ? day(-35) : day(issued + 365),
          reference: `PPE-${digits(r.athlete.id, 5, 11)}`,
          injuryId: null,
        },
        noor,
      );
      n++;
    }
    return n ? `${n} clearances` : null;
  });

  // The daily clearance job, as its cron runs it: the expired clearance above lapses once
  // (`clearance_reminders`; the athlete is already designated not eligible).
  await block("clearance lifecycle", async () => {
    const tableRows = new Map(
      (await medical.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (tableRows.get("clearance_reminders")) return null;
    const r = await medical.runClearanceLifecycle({});
    return `${r.lapsed} lapsed, ${r.reminders} reminders`;
  });

  // --- 5. the code-of-conduct waiver: sent to every family, mostly signed ------------------------
  await block("waivers", async () => {
    const TITLE = "Code of conduct and liability waiver";
    const { templates } = await documents.documentTemplates({}, owner);
    const template =
      templates.find((t) => t.title === TITLE) ??
      (await documents.saveDocumentTemplate(
        {
          idempotencyKey: ctx.key("rec-template", "waiver"),
          kind: "waiver",
          title: TITLE,
          body:
            "I have read Elite Sports Academy's code of conduct and agree that my child will follow " +
            "the coaches' instructions, treat team-mates, opponents and officials with respect, and " +
            "wear the required kit. I understand that sport carries a risk of injury and agree that " +
            "the academy may arrange first aid and emergency treatment if I cannot be reached.",
          validForMonths: 12,
          requiredForRegistration: true,
        },
        owner,
      ));
    const existing = (await documents.signatureRequests({ templateId: template.id }, owner))
      .requests;
    const asked = new Set(existing.map((q) => q.athleteId));
    const toSend = placed
      .filter((r) => r.guardians.length > 0 && !asked.has(r.athlete.id))
      .map((r) => r.athlete.id);
    let sent = 0;
    if (toSend.length) {
      const res = await documents.sendForSignature(
        {
          idempotencyKey: ctx.key("rec-waiver-send", String(toSend.length)),
          templateId: template.id,
          athleteIds: toSend.slice(0, 200),
          dueOn: day(14),
        },
        owner,
      );
      sent = res.sent.length;
    }
    // Most guardians sign; Sara (both children) and a few others still have it to sign.
    const saraId = ctx.userId("sara@elite.academy");
    let signed = 0;
    for (const q of (await documents.signatureRequests({ templateId: template.id }, owner))
      .requests) {
      if (q.effectiveStatus !== "pending") continue;
      const signer = q.signerUserIds[0];
      const email = signer ? emailOfUser.get(signer) : undefined;
      if (!signer || !email || signer === saraId || q.signerUserIds.includes(saraId ?? "-"))
        continue;
      if (hash01(q.athleteId, 12) < 0.15) continue;
      const as = guardian(email);
      const doc = await documents.signatureRequest({ id: q.id }, as);
      const typedName = doc.signerName
        ? `${doc.signerName.firstName} ${doc.signerName.lastName}`.trim()
        : (rows.flatMap((r) => r.guardians).find((g) => g.userId === signer)?.name ?? "");
      await documents.signDocument(
        {
          idempotencyKey: ctx.key("rec-waiver-sign", q.id),
          requestId: q.id,
          typedName,
          drawnSvgPath:
            "M 12 38 C 22 12, 36 12, 44 30 C 52 48, 62 54, 74 28 L 84 20 Q 96 12, 108 32 L 122 28",
          agreed: true,
          deviceHint: "demo-android-app",
        },
        as,
      );
      signed++;
    }
    return sent || signed ? `${sent} sent, ${signed} signed` : null;
  });

  // --- 6. pickup people: named, with a relationship, a phone and (when there is one) a photo ----
  await block("pickup people", async () => {
    const OTHER_PARENT: Record<string, readonly string[]> = {
      mother: ["Tarek", "Sami", "Nabil", "Walid", "Jad", "Fadi"],
      father: ["Rania", "Hind", "Mona", "Lara", "Dina", "Ruba"],
    };
    const GRANDPARENT = ["Fatima", "Mahmoud", "Samira", "Yousef", "Aisha", "Khalil"];
    const DRIVER = ["Rajesh Kumar", "Joseph Mathew", "Arjun Nair", "Imran Qureshi", "Bilal Ahmed"];
    const NANNY = ["Maria Santos", "Grace Dela Cruz", "Ana Reyes", "Joy Villanueva"];
    const pickOf = <T>(xs: readonly T[], s: string, salt: number) =>
      xs[Math.floor(hash01(s, salt) * xs.length)]!;
    const phone = (s: string, salt: number) =>
      `+971 5${digits(s, 1, salt)} ${digits(s, 3, salt + 1)} ${digits(s, 4, salt + 2)}`;
    let added = 0;
    let photos = 0;
    for (const r of placed) {
      const g = primaryOf(r);
      if (!g) continue;
      const family = r.athlete.lastName;
      const want: { name: string; relationship: string; phone: string }[] = [];
      if (r.guardians.length === 1)
        want.push({
          name: `${pickOf(OTHER_PARENT[g.relationship] ?? OTHER_PARENT.father!, family, 20)} ${family}`,
          relationship: "parent",
          phone: phone(family, 21),
        });
      const second = hash01(family, 22);
      want.push(
        second < 0.45
          ? {
              name: `${pickOf(GRANDPARENT, family, 23)} ${family}`,
              relationship: "grandparent",
              phone: phone(family, 24),
            }
          : second < 0.8
            ? { name: pickOf(DRIVER, family, 25), relationship: "driver", phone: phone(family, 26) }
            : { name: pickOf(NANNY, family, 27), relationship: "nanny", phone: phone(family, 28) },
      );
      const as = guardian(g.email);
      const overview = await safety.pickupOverview({ athleteId: r.athlete.id }, as);
      const have = new Set(overview.people.filter((p) => !p.revokedAt).map((p) => p.name));
      for (const w of want) {
        if (have.has(w.name)) continue;
        const portrait = readPortrait("guardians", portraitSlug(w.name));
        if (portrait && !uploads) filesSkipped++;
        const photoRef =
          portrait && uploads
            ? await upload(ctx, as, `pickup-${r.athlete.id}-${portraitSlug(w.name)}`, {
                purpose: "pickup_photo",
                ...portrait,
              })
            : null;
        if (photoRef) photos++;
        await safety.savePickupPerson(
          {
            idempotencyKey: ctx.key("rec-pickup", r.athlete.id, portraitSlug(w.name)),
            athleteId: r.athlete.id,
            name: w.name,
            relationship: w.relationship,
            phone: w.phone,
            photoRef,
            validFrom: day(-30),
            validUntil: null,
            days: null,
          },
          as,
        );
        added++;
      }
    }
    return added ? `${added} people (${photos} with a photo)` : null;
  });

  // --- 7. card photos from the portraits (skipped when the files aren't there) ------------------
  await block("card photos", async () => {
    let n = 0;
    for (const r of placed) {
      const key = seedKeyOf(r);
      const cast = key ? castOf(key) : undefined;
      if (!cast) continue;
      const photo = readPortrait("athletes", cast.slug);
      if (!photo) continue;
      // A guardian sets it, as in the app (an adult athlete without guardians keeps none).
      const g = primaryOf(r);
      if (!g) continue;
      const as = guardian(g.email);
      const extras = await development.playerCardExtras({ athleteId: r.athlete.id }, as);
      if (!extras.photoConsent || !extras.can.setPhoto) continue;
      if (extras.portrait.uri?.startsWith("files/fil_")) continue;
      if (!uploads) {
        filesSkipped++;
        continue;
      }
      const photoId = await upload(ctx, as, `card-${r.athlete.id}`, {
        purpose: "card_photo",
        ...photo,
      });
      const cut = readPortrait("athletes", cast.slug, "-cutout");
      const cutId = cut
        ? await upload(ctx, as, `card-cut-${r.athlete.id}`, { purpose: "card_photo", ...cut })
        : null;
      await development.setCardPhoto(
        {
          idempotencyKey: ctx.key("rec-card-photo", r.athlete.id),
          athleteId: r.athlete.id,
          photoUri: `files/${photoId}`,
          cutoutUri: cutId ? `files/${cutId}` : null,
        },
        as,
      );
      n++;
    }
    return n ? `${n} card photos` : null;
  });

  // --- 8. membership invoices: mostly paid, some overdue, the rest open ---------------------------
  await block("invoices", async () => {
    // The demo accounts' own invoices keep their scripted states (Sara pays by card in the app,
    // Yousef's is past due …).
    const scripted = new Set(
      ["sara@elite.academy", "khalid@elite.academy", "omar@elite.academy", "maya@elite.academy"]
        .map((e) => ctx.userId(e))
        .filter((x): x is string => !!x),
    );
    const today = day(0);
    let paid = 0;
    let overdue = 0;
    for (const inv of (await commerce.adminInvoices({}, karim)).invoices) {
      if (!inv.membershipId || inv.status !== "issued" || scripted.has(inv.payerUserId)) continue;
      const h = hash01(inv.athleteId ?? inv.id, 30);
      if (h < 0.55 && inv.amountDue.amountMinor > 0) {
        await commerce.recordInvoicePayment(
          {
            idempotencyKey: ctx.key("rec-paid", inv.id),
            id: inv.id,
            method: "transfer",
            amountMinor: inv.amountDue.amountMinor,
            reference: `FT${digits(inv.id, 8, 31)}`,
          },
          karim,
        );
        paid++;
      } else if (h < 0.72 && inv.dueOn >= today) {
        await commerce.backdateDemoInvoice({ tenantId: ctx.tenantId, invoiceId: inv.id, days: 25 });
        overdue++;
      }
    }
    if (overdue) await commerce.runDunning({ tenantIds: [ctx.tenantId] });
    return paid || overdue ? `${paid} paid, ${overdue} overdue` : null;
  });

  // --- 9. an in-app inbox for every guardian and coach -----------------------------------------
  await block("inbox", async () => {
    const intents: {
      category: string;
      kind: string;
      dedupeKey: string;
      recipientUserId: string;
      athleteId: string | null;
      title: string;
      body: string;
      createdAt: string;
      channels: string[];
      data: Record<string, string | number | boolean | null>;
    }[] = [];
    const ago = (hours: number) => new Date(ctx.now.getTime() - hours * 3_600_000).toISOString();
    for (const r of placed) {
      const g = primaryOf(r);
      if (!g) continue;
      const child = r.athlete.firstName;
      const team = r.teams[0]?.name ?? "the squad";
      const add = (
        n: number,
        category: string,
        kind: string,
        title: string,
        body: string,
        hours: number,
      ) =>
        intents.push({
          category,
          kind,
          dedupeKey: `demo-inbox:${r.athlete.id}:${g.userId}:${n}`,
          recipientUserId: g.userId,
          athleteId: r.athlete.id,
          title,
          body,
          createdAt: ago(hours),
          channels: ["in_app"],
          data: { athleteId: r.athlete.id },
        });
      add(
        1,
        "schedule",
        "session_reminder",
        `${team} Training tomorrow`,
        `${child}'s session is tomorrow — kit, water and shin pads or goggles.`,
        6,
      );
      add(
        2,
        "documents",
        "document_verified",
        "Medical form verified",
        `The front desk verified ${child}'s medical form.`,
        30,
      );
      add(
        3,
        "progress",
        "card_updated",
        `${child}'s player card was updated`,
        `Coach saved a new assessment for ${child}. See the Progress tab.`,
        52,
      );
      add(
        4,
        "attendance",
        "attendance_recorded",
        "Attendance recorded",
        `${child} was marked present at ${team} Training.`,
        75,
      );
    }
    for (const email of ["omar@elite.academy", "daniel@elite.academy", "lina@elite.academy"]) {
      const userId = ctx.userId(email);
      if (!userId) continue;
      const add = (
        n: number,
        category: string,
        kind: string,
        title: string,
        body: string,
        hours: number,
      ) =>
        intents.push({
          category,
          kind,
          dedupeKey: `demo-inbox:${userId}:${n}`,
          recipientUserId: userId,
          athleteId: null,
          title,
          body,
          createdAt: ago(hours),
          channels: ["in_app"],
          data: {},
        });
      add(
        1,
        "attendance",
        "register_reminder",
        "Register still open",
        "Yesterday's register hasn't been submitted yet.",
        14,
      );
      add(
        2,
        "rsvp",
        "rsvp_summary",
        "RSVPs for this weekend",
        "Most families have replied — a few still to answer.",
        26,
      );
      add(
        3,
        "announcements",
        "announcement",
        "Coaches' meeting on Thursday",
        "Season planning at the clubhouse, 19:30.",
        48,
      );
    }
    let delivered = 0;
    for (let i = 0; i < intents.length; i += 200) {
      const r = await notifications.emitIntents({ intents: intents.slice(i, i + 200) }, owner);
      delivered += r.delivered;
    }
    return delivered ? `${delivered} notifications` : null;
  });

  // --- activity: a pinned staff note with a reply and a reaction, and a QR code (spec 056) --------
  await block("activity", async () => {
    const adam = placed.find((r) => r.athlete.firstName === "Adam");
    const farahId = ctx.userId("farah@elite.academy");
    if (!adam || !farahId) return null;
    const farah = ctx.as("farah@elite.academy", [["admin", root]]);
    const id = adam.athlete.id;
    const page = await activity.recordActivity({ entityType: "athlete", entityId: id }, owner);
    if (page.comments.length) return null;
    const note = await activity.addComment(
      {
        entityType: "athlete",
        entityId: id,
        idempotencyKey: ctx.key("activity", "adam-note"),
        body: `@[Farah](${farahId}) Adam moves up to the U12 squad after half-term — please check his membership covers the extra session.`,
      },
      owner,
    );
    await activity.addComment(
      {
        entityType: "athlete",
        entityId: id,
        idempotencyKey: ctx.key("activity", "adam-reply"),
        parentId: note.id,
        body: "Checked — the family plan already includes three sessions a week.",
      },
      farah,
    );
    await activity.setReaction(
      { id: note.id, idempotencyKey: ctx.key("activity", "adam-react"), emoji: "👍", on: true },
      farah,
    );
    await activity.setCommentState(
      { id: note.id, idempotencyKey: ctx.key("activity", "adam-pin"), action: "pin" },
      owner,
    );
    await activity.issueRecordQr(
      { idempotencyKey: ctx.key("activity", "adam-qr"), publicId: id },
      owner,
    );
    return "2 comments, 1 reaction, 1 QR code";
  });

  // --- people: a visiting child with a guest pass (spec 058 E.21) ------------------------------
  await block("guest visit", async () => {
    const tableRows = new Map(
      (await people.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (tableRows.get("guest_visits")) return null;
    await people.registerGuestAthlete(
      {
        idempotencyKey: ctx.key("rec-guest", "dana"),
        athlete: {
          firstName: "Dana",
          lastName: "Haddad",
          dateOfBirth: `${ctx.now.getUTCFullYear() - 9}-05-14`,
          gender: "female",
        },
        guardian: {
          email: "guest.family@example.com",
          firstName: "Samir",
          lastName: "Haddad",
          relationship: "father",
        },
        consent: { version: "visitor-2026-10", terms: true, photo: true, medical: true },
        validUntil: null,
      },
      owner,
    );
    return "1 guest visit";
  });

  // --- studio: a curriculum of the academy's drills and a prop made from a reference image ------
  await block("studio curriculum", async () => {
    const tableRows = new Map(
      (await studio.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (tableRows.get("curricula")) return null;
    const { drills } = await studio.studioDrills({ sportKey: "football" }, owner);
    const rondo = drills.find((d) => d.title === "Rondo 4v2");
    if (!rondo) throw new Error("the academy's Rondo drill is missing");
    await studio.saveStudioCurriculum(
      {
        idempotencyKey: ctx.key("rec-curriculum", "u10-football"),
        sportKey: "football",
        title: "U10 football programme",
        level: "",
        ageGroup: "U10",
        status: "published",
        summary: "Eight weeks of first touch, passing under pressure and finishing.",
        units: [
          {
            id: "unit-1",
            title: "Week 1 — first touch",
            focus: "Receiving on the half-turn with either foot",
            drills: [{ drillId: rondo.id, durationMin: 15, notes: "Two touches, then one" }],
          },
          {
            id: "unit-2",
            title: "Week 2 — passing under pressure",
            focus: "Scanning before the ball arrives",
            drills: [{ drillId: rondo.id, durationMin: null, notes: null }],
          },
        ],
      },
      owner,
    );
    return "1 curriculum";
  });

  await block("studio prop", async () => {
    const tableRows = new Map(
      (await studio.demoCoverage({ tenantIds: [ctx.tenantId] })).tables.map((t) => [
        t.table,
        t.rows,
      ]),
    );
    if (tableRows.get("studio_props")) return null;
    if (!uploads) {
      filesSkipped++;
      return null;
    }
    // A 1×1 PNG stands in for the reference photo of the object (never a person).
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const imageId = await upload(ctx, owner, "studio-prop-cones", {
      purpose: "studio_prop_image",
      name: "training-cones.png",
      mime: "image/png",
      bytes: png,
    });
    // The prop provider reads the image only once the virus scan has marked it clean.
    await waitClean(owner, imageId, "the prop's reference image");
    await studio.createStudioProp(
      {
        idempotencyKey: ctx.key("rec-studio-prop", "cones"),
        kind: "cones",
        name: "Training cones",
        imageFileId: imageId,
      },
      owner,
    );
    return "1 studio prop";
  });

  // --- tenancy: staff official photos (ACA-1919). Fictional only, the lead's rule: never a person's
  // photo and never a public URL. The image is an existing brand asset of the repo (the academy
  // sites' default share card), uploaded as a private `staff_official_photo` file slot the way
  // the console does; the owner adds it on two coaches' behalf, so it is approved at once.
  await block("staff photos", async () => {
    const { staff } = await tenancy.adminStaff(owner);
    const coaches = staff
      .filter(
        (s) =>
          s.staff.userId &&
          s.staff.userId !== ctx.userId("reem@elite.academy") &&
          /coach/.test(s.staff.title) &&
          !s.officialPhoto?.hasApproved,
      )
      .sort((x, y) => x.email.localeCompare(y.email))
      .slice(0, 2);
    if (!coaches.length) return null;
    if (!uploads) {
      filesSkipped += coaches.length;
      return null;
    }
    const png = readBrandPlaceholder();
    if (!png) throw new Error("no assets/brand/academy-placeholder.png in this checkout");
    for (const c of coaches) {
      const fileId = await upload(ctx, owner, `staff-photo-${c.staff.id}`, {
        purpose: "staff_official_photo",
        name: "academy-placeholder.png",
        mime: "image/png",
        bytes: png,
      });
      // The owner's own upload is approved at once, which needs the scan to have passed.
      await waitClean(owner, fileId, `the staff photo for ${c.staff.id}`);
      // Approving also needs the 256 px variant, made just after the scan; retry until it is.
      await retryWhile("tenancy_staff_photo_still_checking", () =>
        tenancy.setStaffPhoto(
          { idempotencyKey: ctx.key("rec-staff-photo", c.staff.id), staffId: c.staff.id, fileId },
          owner,
        ),
      );
    }
    return `${coaches.length} staff official photos`;
  });

  // --- tenancy: a new squad, so scope provisioning runs as a durable workflow (BL 14.15) -------
  await block("new squad", async () => {
    const { teams } = await tenancy.adminTeams(owner);
    const name = "U8 Mini Kickers";
    if (teams.some((t) => t.team.name === name)) return null;
    const u10 = teams.find((t) => t.team.name === "U10 Boys");
    if (!u10) throw new Error('no team "U10 Boys"');
    await tenancy.upsertTeam(
      {
        idempotencyKey: ctx.key("rec-team", "u8-mini"),
        branchScopeId: u10.team.branchScopeId,
        seasonId: u10.team.seasonId || null,
        name,
        sportKey: "football",
        ageGroup: "U8",
        level: "development",
        capacity: 12,
        coaches: [],
      },
      owner,
    );
    return "1 new squad";
  });

  if (filesSkipped) {
    info("demo-world: no scanner here, file steps skipped", { area: "records", filesSkipped });
    done.push(`file steps skipped (no scanner): ${filesSkipped} files`);
  }
  if (failures.length) throw new Error(failures.join("; "));
  return done.join(", ") || "nothing new";
};
