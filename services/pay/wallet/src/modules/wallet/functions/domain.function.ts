import { createHash, randomBytes } from "node:crypto";
import { crc32 } from "node:zlib";

/*
 * Pure wallet-pass logic (row 2.21, ADR 0023): the QR token, the Apple pass.json + manifest +
 * .pkpass container, and the Google Wallet generic object. No I/O, no secrets.
 *
 * The QR carries an opaque random token and nothing else: no name, id or date. The service stores
 * only its SHA-256, so a database read cannot mint a working code, and revoking the row kills the
 * code at the next scan whatever copy of the pass a phone still holds.
 */

// Literal unions, not `(typeof X)[number]`: Encore's API parser reads these types.
export type PassKind = "membership" | "staff_id" | "loyalty";
/**
 * The passes a member holds for themself (FA-9a, ACA-1283): the staff ID a staff member shows at the
 * gate, and the shop loyalty card a member shows at the till. The subject is the holder; no child.
 */
export type OwnPassKind = "staff_id" | "loyalty";
export const isOwnPassKind = (v: string): v is OwnPassKind => v === "staff_id" || v === "loyalty";
export type PassStatus = "active" | "revoked";

export type Locale = "en" | "ar" | "ru";
export const isLocale = (v: string): v is Locale => v === "en" || v === "ar" || v === "ru";

/** `awp1.` + 256 random bits, base64url: what the QR encodes. */
export const newPassToken = (): string => `awp1.${randomBytes(32).toString("base64url")}`;

export const TOKEN_SHAPE = /^awp1\.[A-Za-z0-9_-]{43}$/;

export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

/** Pass-face labels per kind; the pass shows the holder's locale (sport-agnostic wording). */
interface KindLabels {
  description: string;
  member: string;
  academy: string;
}
const LABELS: Record<PassKind, Record<Locale, KindLabels>> = {
  membership: {
    en: { description: "Membership pass", member: "Member", academy: "Academy" },
    ar: { description: "بطاقة العضوية", member: "العضو", academy: "الأكاديمية" },
    ru: { description: "Членская карта", member: "Участник", academy: "Академия" },
  },
  staff_id: {
    en: { description: "Staff ID", member: "Staff member", academy: "Academy" },
    ar: { description: "بطاقة الموظف", member: "الموظف", academy: "الأكاديمية" },
    ru: { description: "Служебное удостоверение", member: "Сотрудник", academy: "Академия" },
  },
  loyalty: {
    en: { description: "Shop loyalty card", member: "Member", academy: "Academy" },
    ar: { description: "بطاقة ولاء المتجر", member: "العضو", academy: "الأكاديمية" },
    ru: { description: "Карта лояльности магазина", member: "Участник", academy: "Академия" },
  },
};

export const labelsFor = (locale: Locale, kind: PassKind = "membership") => LABELS[kind][locale];

/**
 * What the pass face names: the child's FIRST NAME ONLY (owner decision, 18 Nov: "pass first name only";
 * the app's words say so too). Never the family name, never a date of birth, never a photo. A record with
 * no first name (blank or whitespace) falls back to the neutral "Member" label in the pass's locale, so the
 * face never shows an empty primary field and never reaches for another name field (ACA-1877).
 */
export function passMemberName(
  athlete: { firstName?: string | null },
  locale: Locale = "en",
): string {
  const first = (athlete.firstName ?? "").trim();
  return first || labelsFor(locale).member;
}

export interface PassFace {
  passId: string;
  /** Which pass this is; membership when left out. */
  kind?: PassKind;
  token: string;
  memberName: string;
  academyName: string;
  locale: Locale;
}

/** Apple `pass.json` (generic style). */
export function applePassJson(
  face: PassFace,
  cfg: { passTypeIdentifier: string; teamIdentifier: string },
): Record<string, unknown> {
  const l = labelsFor(face.locale, face.kind);
  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.passTypeIdentifier,
    teamIdentifier: cfg.teamIdentifier,
    serialNumber: face.passId,
    organizationName: face.academyName,
    description: l.description,
    sharingProhibited: true,
    generic: {
      primaryFields: [{ key: "member", label: l.member, value: face.memberName }],
      secondaryFields: [{ key: "academy", label: l.academy, value: face.academyName }],
    },
    barcodes: [
      {
        format: "PKBarcodeFormatQR",
        message: face.token,
        messageEncoding: "iso-8859-1",
        altText: "",
      },
    ],
  };
}

/** `manifest.json`: SHA-1 of every file in the pass (Apple's required digest). */
export function manifestOf(files: Record<string, Buffer>): Buffer {
  const m: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(files))
    m[name] = createHash("sha1").update(bytes).digest("hex");
  return Buffer.from(JSON.stringify(m));
}

/**
 * A zip with every entry STORED (no compression) — all a .pkpass needs.
 * shortcut: no zip64 and no compression; passes are a few KB, upgrade only if images grow.
 */
export function zipStore(files: Record<string, Buffer>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(0, 10); // time + date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** The Academorix mark (apps/academorix/console/public/favicon-48.png): the pass's required icon. */
export const PASS_ICON = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAABD0lEQVR4nOyazwrCMAzGO9nJV/MiCD6kIHjx1bxOKkRqbdeWJU0/ze8w9u+Qb/2SlLWzK3BfzotT5DBdprXnyYfaQedIifm6MWrwRCzi42L04IlQxPsEJXiCRLwOaMETXsTOgQMvYEK1D2EW0gZewOwEOO1vyfvXx9Fxwy4gF7wUXS0kIY51BFoDLL1fYzmRHOCgNl/UBHDZia0TtwTEWY2sD3h6l84Qm0qsdd2c1zlHzEZAm01J3HPSlqO6D0hUGg6h/2EhzTpfokpAPNSt3pf8AF0sJCmsuQqNUHlCrJFp0yRgi32k8sD+jWpjSawNfg74gy0xKfIbFvJAL7MS0AvdBPRWAwJ6s0fM6NttngAAAP//nd6XgwAAAAZJREFUAwAriWvNTGlvPwAAAABJRU5ErkJggg==",
  "base64",
);

/** The pass files before signing: pass.json + icons. */
export function applePassFiles(
  face: PassFace,
  cfg: { passTypeIdentifier: string; teamIdentifier: string },
): Record<string, Buffer> {
  return {
    "pass.json": Buffer.from(JSON.stringify(applePassJson(face, cfg))),
    "icon.png": PASS_ICON,
    "icon@2x.png": PASS_ICON,
  };
}

/** Google Wallet ids allow `[A-Za-z0-9._-]` after the issuer id. */
export const googleObjectSuffix = (passId: string): string =>
  passId.replace(/[^A-Za-z0-9._-]/g, "_");

export const GOOGLE_CLASS_SUFFIX = "academorix_membership";

/** One Google Wallet class per kind; membership keeps its original class id. */
export const googleClassSuffix = (kind: PassKind = "membership"): string =>
  kind === "membership" ? GOOGLE_CLASS_SUFFIX : `academorix_${kind}`;

/**
 * The first name a pass names from a display name ("Sara Haddad" -> "Sara"): the holder's own passes
 * (staff ID, loyalty) follow the membership pass's first-name-only rule; blank falls back to the label.
 */
export const firstNameOf = (displayName: string | null | undefined): string =>
  (displayName ?? "").trim().split(/\s+/)[0] ?? "";

/** The name a holder's own pass shows: their first name, or the kind's neutral label when blank. */
export const ownPassMemberName = (
  displayName: string | null | undefined,
  locale: Locale,
  kind: OwnPassKind,
): string => firstNameOf(displayName) || labelsFor(locale, kind).member;

/** The `savetopay` JWT claims' `payload`: one generic class + one generic object. */
export function googleSavePayload(face: PassFace, issuerId: string): Record<string, unknown> {
  const l = labelsFor(face.locale, face.kind);
  const classId = `${issuerId}.${googleClassSuffix(face.kind)}`;
  const str = (value: string) => ({ defaultValue: { language: face.locale, value } });
  return {
    genericClasses: [{ id: classId }],
    genericObjects: [
      {
        id: `${issuerId}.${googleObjectSuffix(face.passId)}`,
        classId,
        state: "ACTIVE",
        cardTitle: str(face.academyName),
        subheader: str(l.member),
        header: str(face.memberName),
        barcode: { type: "QR_CODE", value: face.token, alternateText: "" },
      },
    ],
  };
}
