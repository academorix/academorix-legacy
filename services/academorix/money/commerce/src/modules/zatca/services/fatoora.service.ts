import { appMeta } from "encore.dev";

import type { FatooraEnv } from "../functions/crypto.function";
import { fakeFatoora } from "../functions/fake-fatoora.function";

/*
 * The ZATCA Fatoora API (E-Invoicing Developer Portal, API v2), over fetch:
 *
 *   POST /compliance                     OTP header + CSR       → compliance CSID
 *   POST /compliance/invoices            compliance CSID auth   → one sample document checked
 *   POST /production/csids               compliance CSID auth   → production CSID
 *   POST /invoices/clearance/single      production CSID auth   → B2B (standard) clearance
 *   POST /invoices/reporting/single      production CSID auth   → B2C (simplified) reporting
 *
 * Environments: production → `core`; every other cloud environment → the developer-portal
 * SANDBOX (ZATCA's non-prod endpoint, no real invoices reach the tax authority); local / test
 * → an offline fake (fake-fatoora.ts) so `encore test` needs no network and no OTP.
 * The CSID token + secret are credentials (sealed at rest, credentials.ts); never logged.
 */

const GATEWAY = "https://gw-fatoora.zatca.gov.sa/e-invoicing";
const BASE: Record<FatooraEnv, string> = {
  sandbox: `${GATEWAY}/developer-portal`,
  simulation: `${GATEWAY}/simulation`,
  production: `${GATEWAY}/core`,
};

export interface CsidResponse {
  requestID?: number | string;
  dispositionMessage?: string;
  binarySecurityToken?: string;
  secret?: string;
  errors?: unknown;
}

export interface ZatcaMessage {
  code?: string;
  message?: string;
}

export interface SubmitResponse {
  validationResults?: {
    status?: "PASS" | "WARNING" | "ERROR";
    warningMessages?: ZatcaMessage[];
    errorMessages?: ZatcaMessage[];
  };
  clearanceStatus?: string;
  reportingStatus?: string;
  /** Clearance: the invoice ZATCA stamped (base64 XML). */
  clearedInvoice?: string;
}

export interface FatooraResult<T> {
  status: number;
  body: T;
}

export interface Csid {
  token: string;
  secret: string;
}

export interface FatooraDoc {
  invoiceHash: string;
  uuid: string;
  /** base64 of the signed XML. */
  invoice: string;
}

export interface Fatoora {
  env: FatooraEnv | "fake";
  complianceCsid(csrB64: string, otp: string): Promise<FatooraResult<CsidResponse>>;
  complianceInvoice(auth: Csid, doc: FatooraDoc): Promise<FatooraResult<SubmitResponse>>;
  productionCsid(auth: Csid, complianceRequestId: string): Promise<FatooraResult<CsidResponse>>;
  clearance(auth: Csid, doc: FatooraDoc): Promise<FatooraResult<SubmitResponse>>;
  reporting(auth: Csid, doc: FatooraDoc): Promise<FatooraResult<SubmitResponse>>;
}

const basic = (a: Csid) => `Basic ${Buffer.from(`${a.token}:${a.secret}`).toString("base64")}`;

export function httpFatoora(env: FatooraEnv): Fatoora {
  const call = async <T>(
    path: string,
    body: unknown,
    headers: Record<string, string>,
  ): Promise<FatooraResult<T>> => {
    const r = await fetch(`${BASE[env]}${path}`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "accept-language": "en",
        "accept-version": "V2",
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await r.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = {};
    }
    return { status: r.status, body: parsed as T };
  };
  return {
    env,
    complianceCsid: (csr, otp) => call("/compliance", { csr }, { otp }),
    complianceInvoice: (auth, doc) =>
      call("/compliance/invoices", doc, { authorization: basic(auth) }),
    productionCsid: (auth, id) =>
      call("/production/csids", { compliance_request_id: id }, { authorization: basic(auth) }),
    clearance: (auth, doc) =>
      call("/invoices/clearance/single", doc, {
        authorization: basic(auth),
        "clearance-status": "1",
      }),
    reporting: (auth, doc) =>
      call("/invoices/reporting/single", doc, { authorization: basic(auth) }),
  };
}

const env = () => appMeta().environment;

/** The Fatoora environment this deployment talks to. */
export function fatooraEnv(): FatooraEnv | "fake" {
  if (env().cloud === "local" || env().type === "test") return "fake";
  return env().type === "production" ? "production" : "sandbox";
}

export function fatoora(): Fatoora {
  const e = fatooraEnv();
  return e === "fake" ? fakeFatoora : httpFatoora(e);
}

/** ZATCA's messages, flattened for an error / the submission log (no invoice content). */
export function messagesOf(r: SubmitResponse | CsidResponse): string[] {
  const v = (r as SubmitResponse).validationResults;
  const errs = [...(v?.errorMessages ?? []), ...(v?.warningMessages ?? [])];
  const out = errs.map((m) => `${m.code ?? ""} ${m.message ?? ""}`.trim()).filter(Boolean);
  const raw = (r as CsidResponse).errors;
  if (Array.isArray(raw))
    out.push(...raw.map((x) => (typeof x === "string" ? x : JSON.stringify(x))));
  const disp = (r as CsidResponse).dispositionMessage;
  if (disp && disp !== "ISSUED") out.push(disp);
  return out.slice(0, 20).map((m) => m.slice(0, 300));
}
