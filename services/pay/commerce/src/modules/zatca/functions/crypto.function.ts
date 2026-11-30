import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  X509Certificate,
  type KeyObject,
} from "node:crypto";

import {
  bits,
  children,
  ctx,
  int,
  oid,
  parse,
  PEM,
  printable,
  seq,
  set,
  octets,
  utf8,
} from "./asn1.function";

/*
 * ZATCA Phase 2 cryptography (E-Invoicing Security Features spec):
 *  - an EC key on secp256k1 per EGS unit (one per issuing entity here);
 *  - the CSR with ZATCA's certificate-template extension and the EGS identity in the
 *    subjectAltName directory name;
 *  - ECDSA-SHA256 signatures (DER), certificate facts for the XAdES block and QR tags 8 / 9.
 * The private key never leaves the service unsealed (credentials.ts seals it at rest).
 */

const OID = {
  ecPublicKey: "1.2.840.10045.2.1",
  ecdsaSha256: "1.2.840.10045.4.3.2",
  extensionRequest: "1.2.840.113549.1.9.14",
  certificateTemplateName: "1.3.6.1.4.1.311.20.2",
  subjectAltName: "2.5.29.17",
  country: "2.5.4.6",
  org: "2.5.4.10",
  orgUnit: "2.5.4.11",
  commonName: "2.5.4.3",
  surname: "2.5.4.4",
  uid: "0.9.2342.19200300.100.1.1",
  title: "2.5.4.12",
  registeredAddress: "2.5.4.26",
  businessCategory: "2.5.4.15",
} as const;

export type FatooraEnv = "sandbox" | "simulation" | "production";

/** The certificate template each Fatoora environment issues against. */
export const CERT_TEMPLATE: Record<FatooraEnv, string> = {
  sandbox: "TSTZATCA-Code-Signing",
  simulation: "PREZATCA-Code-Signing",
  production: "ZATCA-Code-Signing",
};

export function newEgsKey(): { privateKeyPem: string; key: KeyObject } {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "secp256k1" });
  return {
    key: privateKey,
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

export const loadKey = (pem: string) => createPrivateKey(pem);

export interface CsrSubject {
  /** Common name — the EGS unit's name. */
  commonName: string;
  /** Organization (the taxpayer's legal name) and unit (branch / entity). */
  organization: string;
  organizationUnit: string;
  /** EGS serial: `1-<solution>|2-<model>|3-<serial>`. */
  egsSerial: string;
  vatNumber: string;
  /** Invoice types the unit issues: `1100` = standard + simplified. */
  invoiceTypes: "1100" | "1000" | "0100";
  location: string;
  industry: string;
}

const rdn = (type: string, value: Buffer) => set(seq(oid(type), value));

/** PKCS#10 CSR (DER), signed with the EGS key. */
export function buildCsr(key: KeyObject, s: CsrSubject, env: FatooraEnv): Buffer {
  const spki = Buffer.from(createPublicKey(key).export({ type: "spki", format: "der" }));
  const subject = seq(
    rdn(OID.country, printable("SA")),
    rdn(OID.orgUnit, utf8(s.organizationUnit)),
    rdn(OID.org, utf8(s.organization)),
    rdn(OID.commonName, utf8(s.commonName)),
  );
  const dirName = seq(
    rdn(OID.surname, utf8(s.egsSerial)),
    rdn(OID.uid, utf8(s.vatNumber)),
    rdn(OID.title, utf8(s.invoiceTypes)),
    rdn(OID.registeredAddress, utf8(s.location)),
    rdn(OID.businessCategory, utf8(s.industry)),
  );
  const extensions = seq(
    seq(oid(OID.certificateTemplateName), octets(printable(CERT_TEMPLATE[env]))),
    seq(oid(OID.subjectAltName), octets(seq(ctx(4, dirName)))),
  );
  const info = seq(int(0), subject, spki, ctx(0, seq(oid(OID.extensionRequest), set(extensions))));
  return seq(info, seq(oid(OID.ecdsaSha256)), bits(sign("sha256", info, key)));
}

/** What Fatoora's `/compliance` takes: base64 of the PEM text. */
export const csrForFatoora = (csrDer: Buffer) =>
  Buffer.from(PEM("CERTIFICATE REQUEST", csrDer)).toString("base64");

/** ECDSA-SHA256 over `data`, base64 (DER signature). */
export const signB64 = (data: Buffer, key: KeyObject) =>
  sign("sha256", data, key).toString("base64");

export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();

/**
 * Fatoora returns the certificate as `binarySecurityToken`: base64 of the base64 DER text.
 * `certB64` is that inner base64 (what ds:X509Certificate carries).
 */
export const certFromToken = (binarySecurityToken: string) =>
  Buffer.from(binarySecurityToken, "base64").toString("ascii").trim();

export interface CertFacts {
  certB64: string;
  /** RFC 4514-style issuer, most specific first (`CN=…, DC=…`). */
  issuerName: string;
  /** Decimal serial number. */
  serialNumber: string;
  /** SubjectPublicKeyInfo DER — QR tag 8. */
  publicKeyDer: Buffer;
  /** The CA's signature over the certificate — QR tag 9. */
  certificateSignature: Buffer;
  notAfter: Date;
}

export function certFacts(certB64: string): CertFacts {
  const der = Buffer.from(certB64, "base64");
  const x = new X509Certificate(der);
  const [, , sig] = children(parse(der));
  if (!sig || sig.tag !== 0x03) throw new Error("certificate: no signature");
  return {
    certB64,
    issuerName: x.issuer.split("\n").filter(Boolean).reverse().join(", "),
    serialNumber: BigInt(`0x${x.serialNumber}`).toString(10),
    publicKeyDer: Buffer.from(x.publicKey.export({ type: "spki", format: "der" })),
    certificateSignature: sig.body.subarray(1),
    notAfter: new Date(x.validTo),
  };
}
