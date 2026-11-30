import { generateKeyPairSync, randomBytes, sign } from "node:crypto";

import { bits, children, ctx, int, oid, parse, seq, set, utcTime, utf8 } from "./asn1.function";
import type {
  Csid,
  CsidResponse,
  Fatoora,
  FatooraDoc,
  FatooraResult,
  SubmitResponse,
} from "../services/fatoora.service";
import { verifySignedInvoice } from "./ubl.function";

/*
 * Offline stand-in for the Fatoora API (local / test only — fatoora.ts never picks it in a
 * cloud environment). It issues real X.509 certificates for the CSR's key from a throwaway CA,
 * checks each submitted document with our own verifier (hash + signature), and can be told to
 * answer the next calls with an error so retries are testable. OTP `000000` is "invalid".
 */

const ca = generateKeyPairSync("ec", { namedCurve: "secp256k1" }).privateKey;
const name = (cn: string) => seq(set(seq(oid("2.5.4.3"), utf8(cn))));
const ECDSA_SHA256 = seq(oid("1.2.840.10045.4.3.2"));

function issue(spki: Buffer, cn: string): string {
  const now = Date.now();
  const tbs = seq(
    ctx(0, int(2)),
    int(randomBytes(8)),
    ECDSA_SHA256,
    name("FAKE-ZATCA-CA"),
    seq(utcTime(new Date(now - 60_000)), utcTime(new Date(now + 365 * 86_400_000))),
    name(cn),
    spki,
  );
  return seq(tbs, ECDSA_SHA256, bits(sign("sha256", tbs, ca))).toString("base64");
}

/** The CSR's SubjectPublicKeyInfo (CertificationRequestInfo's third field). */
function csrSpki(csrB64: string): Buffer {
  const pem = Buffer.from(csrB64, "base64").toString("ascii");
  const der = Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
  const [info] = children(parse(der));
  return children(info!)[2]!.raw;
}

const keys = new Map<string, Buffer>();
const issued = new Set<string>();
let failures: { status: number; left: number } | null = null;

const ok = <T>(body: T, status = 200): FatooraResult<T> => ({ status, body });

function csid(spki: Buffer, cn: string): CsidResponse {
  const requestID = String(Date.now()) + randomBytes(2).readUInt16BE(0);
  keys.set(requestID, spki);
  const token = Buffer.from(issue(spki, cn)).toString("base64");
  const secret = randomBytes(16).toString("base64");
  issued.add(`${token}:${secret}`);
  return { requestID, dispositionMessage: "ISSUED", binarySecurityToken: token, secret };
}

function check(auth: Csid, doc: FatooraDoc): SubmitResponse | null {
  if (!issued.has(`${auth.token}:${auth.secret}`)) return null;
  const { hashOk, signatureOk } = verifySignedInvoice(
    Buffer.from(doc.invoice, "base64").toString("utf8"),
  );
  const errorMessages = [
    ...(hashOk ? [] : [{ code: "invalid-invoice-hash", message: "hash mismatch" }]),
    ...(signatureOk ? [] : [{ code: "invalid-signature", message: "signature invalid" }]),
  ];
  return { validationResults: { status: errorMessages.length ? "ERROR" : "PASS", errorMessages } };
}

function injected<T>(): FatooraResult<T> | null {
  if (!failures || failures.left <= 0) return null;
  failures.left -= 1;
  return { status: failures.status, body: {} as T };
}

export const fakeFatoora: Fatoora & {
  /** Tests: answer the next `count` submissions with `status` (e.g. 503, 400). */
  failNext(count: number, status: number): void;
} = {
  env: "fake",
  failNext(count, status) {
    failures = { status, left: count };
  },
  async complianceCsid(csr, otp) {
    if (!/^\d{6}$/.test(otp) || otp === "000000")
      return ok<CsidResponse>({ errors: ["Invalid OTP"] }, 400);
    return ok(csid(csrSpki(csr), "FAKE-COMPLIANCE"));
  },
  async complianceInvoice(auth, doc) {
    const r = check(auth, doc);
    return r ? ok(r, r.validationResults?.status === "ERROR" ? 400 : 200) : ok({}, 401);
  },
  async productionCsid(auth, id) {
    const spki = keys.get(id);
    if (!issued.has(`${auth.token}:${auth.secret}`) || !spki) return ok<CsidResponse>({}, 401);
    return ok(csid(spki, "FAKE-PRODUCTION"));
  },
  async clearance(auth, doc) {
    const fail = injected<SubmitResponse>();
    if (fail) return fail;
    const r = check(auth, doc);
    if (!r) return ok({}, 401);
    if (r.validationResults?.status === "ERROR")
      return ok({ ...r, clearanceStatus: "NOT_CLEARED" }, 400);
    return ok({ ...r, clearanceStatus: "CLEARED", clearedInvoice: doc.invoice });
  },
  async reporting(auth, doc) {
    const fail = injected<SubmitResponse>();
    if (fail) return fail;
    const r = check(auth, doc);
    if (!r) return ok({}, 401);
    if (r.validationResults?.status === "ERROR")
      return ok({ ...r, reportingStatus: "NOT_REPORTED" }, 400);
    return ok({ ...r, reportingStatus: "REPORTED" });
  },
};
