import { buildZatcaInvoice, parseZatcaQr, ZATCA_FIRST_PIH } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { createPublicKey, verify } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { children, parse } from "../functions/asn1.function";
import {
  buildCsr,
  certFacts,
  certFromToken,
  csrForFatoora,
  newEgsKey,
} from "../functions/crypto.function";
import { backoffMs, submitDue } from "../services/einvoice.service";
import { fakeFatoora } from "../functions/fake-fatoora.function";
import {
  invoiceHash,
  invoiceXml,
  signInvoice,
  verifySignedInvoice,
} from "../functions/ubl.function";

/*
 * ZATCA Phase 2, offline: the CSR, UBL 2.1 XML + hash + XAdES signature + QR tags 1–9 (unit),
 * then onboarding with the owner's OTP, signing at issue, reporting with retries / rejection,
 * the sandbox check and tenant isolation — all against the offline Fatoora fake. No network,
 * no OTP, no secret.
 */

const SELLER = {
  name: "شركة النخبة الرياضية",
  vatNumber: "310122393500003",
  crNumber: "1010010000",
  address: {
    street: "King Fahd Rd",
    buildingNumber: "1234",
    district: "Al Olaya",
    city: "Riyadh",
    postalCode: "12345",
    country: "SA",
  },
};

const sample = (over: Partial<Parameters<typeof buildZatcaInvoice>[0]> = {}) =>
  buildZatcaInvoice({
    uuid: "3cf5ee18-ee25-44ea-a444-2c37ba7f28be",
    number: "RUH-00001",
    kind: "simplified",
    typeCode: 388,
    issuedAt: "2026-10-11T08:30:00.000Z",
    icv: 7,
    previousInvoiceHash: ZATCA_FIRST_PIH,
    currency: "SAR",
    seller: SELLER,
    buyer: null,
    rateBps: 1500,
    lines: [
      { name: "Swim camp", quantity: 1, unitMinor: 80_000, discountMinor: 0 },
      { name: "Kit & cap <junior>", quantity: 2, unitMinor: 5_000, discountMinor: 1_000 },
    ],
    ...over,
  });

/** A certificate the offline fake issues for a fresh key (what onboarding receives). */
async function signer() {
  const { key } = newEgsKey();
  const csr = buildCsr(
    key,
    {
      commonName: "EGS-test",
      organization: SELLER.name,
      organizationUnit: "Riyadh North",
      egsSerial: "1-Academorix|2-Console|3-test",
      vatNumber: SELLER.vatNumber,
      invoiceTypes: "1100",
      location: "1234 King Fahd Rd, Riyadh",
      industry: "Sports academy",
    },
    "sandbox",
  );
  const r = await fakeFatoora.complianceCsid(csrForFatoora(csr), "123456");
  return { key, cert: certFacts(certFromToken(r.body.binarySecurityToken!)), csr };
}

describe("crypto + UBL (offline)", () => {
  it("builds a signed PKCS#10 CSR with the ZATCA template and the EGS identity", async () => {
    const { key, csr } = await signer();
    const [info, , sig] = children(parse(csr));
    const der = csr.toString("latin1");
    expect(der).toContain("TSTZATCA-Code-Signing");
    expect(der).toContain("1-Academorix|2-Console|3-test");
    expect(der).toContain(SELLER.vatNumber);
    expect(verify("sha256", info!.raw, createPublicKey(key), sig!.body.subarray(1))).toBe(true);
    // Fatoora takes base64 of the PEM text.
    expect(Buffer.from(csrForFatoora(csr), "base64").toString()).toMatch(
      /^-----BEGIN CERTIFICATE REQUEST-----\n/,
    );
  });

  it("writes canonical UBL: escaped, no shorthand, discounts at price level, credit notes referenced", () => {
    const d = sample();
    const xml = invoiceXml(d, {});
    expect(
      xml.startsWith(
        '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac=',
      ),
    ).toBe(true);
    expect(xml).not.toMatch(/\/>/);
    expect(xml).toContain("<cbc:Name>Kit &amp; cap &lt;junior&gt;</cbc:Name>");
    expect(xml).toContain('<cbc:InvoiceTypeCode name="0200000">388</cbc:InvoiceTypeCode>');
    expect(xml).toContain("<cbc:ID>ICV</cbc:ID><cbc:UUID>7</cbc:UUID>");
    expect(xml).toContain('<cbc:Amount currencyID="SAR">5.00</cbc:Amount>'); // 10.00 discount over 2
    expect(xml).toContain('<cbc:PayableAmount currencyID="SAR">1023.50</cbc:PayableAmount>');
    const cn = invoiceXml(
      sample({ typeCode: 381, billingReference: { invoiceNumber: "RUH-00001", reason: "Refund" } }),
      {},
    );
    expect(cn).toContain(
      "<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>RUH-00001</cbc:ID>",
    );
    expect(cn).toContain("<cbc:InstructionNote>Refund</cbc:InstructionNote>");
  });

  it("signs: the hash excludes signature + QR, the signature verifies, the QR carries tags 1–9", async () => {
    const s = await signer();
    const d = sample();
    const signed = signInvoice(d, {}, s, new Date("2026-10-11T08:30:05Z"));
    expect(signed.invoiceHash).toBe(invoiceHash(d, {}));
    expect(signed.xml).toContain(`<ds:DigestValue>${signed.invoiceHash}</ds:DigestValue>`);
    expect(signed.xml).toContain("<xades:SigningTime>2026-10-11T08:30:05</xades:SigningTime>");
    expect(signed.xml).toContain(
      `<ds:X509SerialNumber xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${s.cert.serialNumber}</ds:X509SerialNumber>`,
    );
    expect(verifySignedInvoice(signed.xml)).toEqual({ hashOk: true, signatureOk: true });
    const tags = parseZatcaQr(signed.qr);
    expect([...tags.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(tags.get(1)).toBe(SELLER.name);
    expect(tags.get(3)).toBe("2026-10-11T08:30:00");
    expect(tags.get(4)).toBe("1023.50");
    expect(tags.get(6)).toBe(signed.invoiceHash);
    expect(tags.get(7)).toBe(signed.signature);
    // Any change to the invoice body breaks the hash.
    const tampered = signed.xml.replace(
      '<cbc:PayableAmount currencyID="SAR">1023.50',
      '<cbc:PayableAmount currencyID="SAR">1.00',
    );
    expect(verifySignedInvoice(tampered).hashOk).toBe(false);
  });

  it("backs off 1, 2, 4 … minutes, capped at 6 hours", () => {
    expect(backoffMs(1)).toBe(120_000);
    expect(backoffMs(3)).toBe(480_000);
    expect(backoffMs(20)).toBe(6 * 3_600_000);
  });
});

let W: World;
let saId: string;

async function riyadhInvoice() {
  const camp = await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "camp",
      name: "Swim camp",
      description: "4 days",
      priceMinor: 80_000,
      currency: "SAR",
      returnWindowDays: null,
      variants: [],
      sessions: null,
      active: true,
    },
    { authData: W.owner },
  );
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.riyadh.id,
      lines: [{ productId: camp.id, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
  return o.invoiceId!;
}

const submissions = () => commerce.zatcaSubmissions({}, { authData: W.finance });
const statusOf = async (number: string) =>
  (await submissions()).submissions.find((s) => s.number === number)?.status;

describe("onboarding, signing at issue, reporting", () => {
  beforeAll(async () => {
    W = await makeWorld("zat");
    const v = await commerce.invoicingSettings({ authData: W.owner });
    saId = v.entities.find((e) => e.entity.country === "SA")!.entity.id;
    await commerce.updateZatcaProfile(
      {
        idempotencyKey: idem(),
        entityId: saId,
        enabled: true,
        defaultKind: "simplified",
        address: SELLER.address,
        invoicePrefix: "RUH",
        onboarding: "production_csid", // ignored: server-owned
      },
      { authData: W.owner },
    );
  });

  it("a bad OTP is refused by ZATCA and nothing is stored; finance can't onboard", async () => {
    await expect(
      commerce.onboardZatca(
        { idempotencyKey: idem(), entityId: saId, otp: "000000" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      commerce.onboardZatca(
        { idempotencyKey: idem(), entityId: saId, otp: "12ab" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      commerce.onboardZatca(
        { idempotencyKey: idem(), entityId: saId, otp: "123456" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const v = await commerce.invoicingSettings({ authData: W.owner });
    const sa = v.entities.find((e) => e.entity.id === saId)!;
    expect(sa.zatcaCsid).toBeNull();
    expect(sa.zatca?.onboarding).toBe("not_started");
  });

  it("the OTP onboards: compliance checks pass, production CSID stored sealed, view shows facts only", async () => {
    const key = idem();
    const v = await commerce.onboardZatca(
      { idempotencyKey: key, entityId: saId, otp: "123456" },
      { authData: W.owner },
    );
    const sa = v.entities.find((e) => e.entity.id === saId)!;
    expect(v.zatcaEnvironment).toBe("fake");
    expect(sa.zatca?.onboarding).toBe("production_csid");
    expect(sa.zatcaCsid?.checks).toHaveLength(6);
    expect(sa.zatcaCsid?.checks.every((c) => c.status === "PASS")).toBe(true);
    const json = JSON.stringify(v);
    expect(json).not.toMatch(/PRIVATE KEY|csid_secret|binarySecurityToken/);
    // At rest: the key and secret are sealed, never plaintext.
    const rows = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ private_key: string; csid_secret: string }[]>(
        `SELECT private_key, csid_secret FROM zatca_credentials`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.private_key).toMatch(/^dev:/);
    expect(rows[0]!.private_key).not.toContain("BEGIN");
    // The same Idempotency-Key answers without a second ZATCA call (the OTP was single use).
    const again = await commerce.onboardZatca(
      { idempotencyKey: key, entityId: saId, otp: "000000" },
      { authData: W.owner },
    );
    expect(again.entities.find((e) => e.entity.id === saId)!.zatcaCsid).not.toBeNull();
  });

  it("issued invoices are signed (QR tags 1–9, chained PIH) and reported once by the queue", async () => {
    const first = await riyadhInvoice();
    const second = await riyadhInvoice();
    const z1 = await commerce.zatcaPreview({ invoiceId: first }, { authData: W.owner });
    const z2 = await commerce.zatcaPreview({ invoiceId: second }, { authData: W.owner });
    expect([...parseZatcaQr(z1.data!.qr).keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(z1.data!.previousInvoiceHash).toBe(ZATCA_FIRST_PIH);
    expect(z2.data!.previousInvoiceHash).toBe(parseZatcaQr(z1.data!.qr).get(6));
    expect(z2.data!.icv).toBe(z1.data!.icv + 1);
    expect(await statusOf(z1.data!.number)).toBe("pending");

    const out = await submitDue(W.tenantId);
    expect(out).toMatchObject({ submitted: 2, done: 2 });
    expect(await statusOf(z1.data!.number)).toBe("reported");
    expect((await submitDue(W.tenantId)).submitted).toBe(0);
  });

  it("a 5xx is retried with backoff; a 400 is rejected for good", async () => {
    const inv = await riyadhInvoice();
    const n = (await commerce.zatcaPreview({ invoiceId: inv }, { authData: W.owner })).data!.number;
    fakeFatoora.failNext(1, 503);
    expect(await submitDue(W.tenantId)).toMatchObject({ submitted: 1, retrying: 1 });
    const row = (await submissions()).submissions.find((s) => s.number === n)!;
    expect(row).toMatchObject({ status: "pending", attempts: 1 });
    expect(row.messages).toContain("HTTP 503");
    expect((await submitDue(W.tenantId)).submitted).toBe(0); // not due yet
    expect(await submitDue(W.tenantId, new Date(Date.now() + 3 * 60_000))).toMatchObject({
      done: 1,
    });
    expect(await statusOf(n)).toBe("reported");

    const bad = await riyadhInvoice();
    const bn = (await commerce.zatcaPreview({ invoiceId: bad }, { authData: W.owner })).data!
      .number;
    fakeFatoora.failNext(1, 400);
    expect(await submitDue(W.tenantId)).toMatchObject({ rejected: 1 });
    expect(await statusOf(bn)).toBe("rejected");
    const v = await commerce.invoicingSettings({ authData: W.owner });
    expect(v.zatcaSubmissions.rejected).toBe(1);
  });

  it("a refund's credit note is a signed 381 referencing the invoice, reported too", async () => {
    const inv = await riyadhInvoice();
    const z = (await commerce.zatcaPreview({ invoiceId: inv }, { authData: W.owner })).data!;
    await commerce.recordInvoicePayment(
      {
        id: inv,
        idempotencyKey: idem(),
        method: "transfer",
        amountMinor: 92_000,
        reference: "TRX-Z",
      },
      { authData: W.finance },
    );
    await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        invoiceId: inv,
        amountMinor: 23_000,
        destination: "wallet",
        reason: "goodwill",
        note: "Goodwill",
      },
      { authData: W.finance },
    );
    const cn = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<
        {
          number: string;
          zatca: { typeCode: number; billingReference: { invoiceNumber: string }; qr: string };
        }[]
      >(
        `SELECT number, zatca FROM credit_notes WHERE invoice_id = (SELECT id FROM invoices WHERE number = ?)`,
        [z.number],
      ),
    );
    expect(cn).toHaveLength(1);
    expect(cn[0]!.zatca).toMatchObject({
      typeCode: 381,
      billingReference: { invoiceNumber: z.number },
    });
    expect(parseZatcaQr(cn[0]!.zatca.qr).get(4)).toBe("230.00");
    expect(await statusOf(cn[0]!.number)).toBe("pending");
    await submitDue(W.tenantId);
    expect(await statusOf(cn[0]!.number)).toBe("reported");
  });

  it("the sandbox check reports a signed sample (non-prod only)", async () => {
    const r = await commerce.zatcaSandboxCheck({ entityId: saId }, { authData: W.owner });
    expect(r).toMatchObject({ status: "REPORTED", httpStatus: 200 });
  });

  it("another academy sees none of it", async () => {
    const other = await makeWorld("zat2");
    expect((await commerce.zatcaSubmissions({}, { authData: other.finance })).submissions).toEqual(
      [],
    );
    const v = await commerce.invoicingSettings({ authData: other.owner });
    expect(v.entities.every((e) => e.zatcaCsid === null)).toBe(true);
    await expect(
      commerce.zatcaSandboxCheck({ entityId: saId }, { authData: other.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
