import { buildZatcaQr, type ZatcaInvoiceData, type ZatcaParty } from "@academorix/domain";
import { verify, X509Certificate, type KeyObject } from "node:crypto";

import { sha256, signB64, type CertFacts } from "./crypto.function";

/*
 * ZATCA UBL 2.1 invoice XML (simplified + standard; 388 invoice, 381 credit note, 383 debit
 * note), its hash and the XAdES-BES enveloped signature (E-Invoicing XML Implementation
 * Standard + Security Features).
 *
 * The XML is written compact (no whitespace between elements) and already in C14N 1.1 form:
 * attributes sorted, namespaces declared once on the root, no empty-element shorthand,
 * C14N escaping. So the invoice hash — SHA-256 over the canonical document WITHOUT
 * ext:UBLExtensions, cac:Signature and the QR AdditionalDocumentReference — is the hash of
 * exactly the string `invoiceXml(data, {})` returns. The signature, the signed-properties
 * digest and the certificate digest follow the ZATCA SDK's conventions (the digests are
 * base64 of the hex SHA-256). ZATCA's compliance check during onboarding is what proves the
 * bytes; `verifySignedInvoice` re-checks our own output offline.
 */

const NS = {
  inv: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
  cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
  ext: "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2",
  sig: "urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2",
  sac: "urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2",
  sbc: "urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2",
  ds: "http://www.w3.org/2000/09/xmldsig#",
  xades: "http://uri.etsi.org/01903/v1.3.2#",
};
const SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256";
const C14N11 = "http://www.w3.org/2006/12/xml-c14n11";
const XPATH = "http://www.w3.org/TR/1999/REC-xpath-19991116";

const text = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#xD;");
const attr = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");

/** One element; attributes are emitted sorted by name (C14N order for unprefixed attributes). */
function el(
  name: string,
  attrs: Record<string, string> | null,
  ...content: (string | false | null | undefined)[]
) {
  const a = attrs
    ? Object.keys(attrs)
        .sort()
        .map((k) => ` ${k}="${attr(attrs[k]!)}"`)
        .join("")
    : "";
  return `<${name}${a}>${content.filter((c): c is string => typeof c === "string").join("")}</${name}>`;
}
/** Text-only element. */
const t = (name: string, value: string, attrs: Record<string, string> | null = null) =>
  el(name, attrs, text(value));

const minor = (s: string) => Math.round(Number(s) * 100);
const amount = (m: number) => {
  const neg = m < 0;
  const v = Math.abs(m).toString().padStart(3, "0");
  return `${neg ? "-" : ""}${v.slice(0, -2)}.${v.slice(-2)}`;
};

export interface UblExtras {
  /** Standard (B2B) invoices: the buyer. Simplified invoices may leave it out. */
  buyer?: ZatcaParty | null;
  /** Supply date (KSA-5) — standard invoices; defaults to the issue date. */
  supplyDate?: string;
}

function party(p: ZatcaParty, buyer: boolean): string {
  const a = p.address;
  return el(
    "cac:Party",
    null,
    !buyer && p.crNumber
      ? el("cac:PartyIdentification", null, t("cbc:ID", p.crNumber, { schemeID: "CRN" }))
      : null,
    a
      ? el(
          "cac:PostalAddress",
          null,
          t("cbc:StreetName", a.street),
          a.additionalNumber ? t("cbc:AdditionalStreetName", a.additionalNumber) : null,
          t("cbc:BuildingNumber", a.buildingNumber),
          t("cbc:CitySubdivisionName", a.district),
          t("cbc:CityName", a.city),
          t("cbc:PostalZone", a.postalCode),
          el("cac:Country", null, t("cbc:IdentificationCode", a.country)),
        )
      : null,
    p.vatNumber
      ? el(
          "cac:PartyTaxScheme",
          null,
          t("cbc:CompanyID", p.vatNumber),
          el("cac:TaxScheme", null, t("cbc:ID", "VAT")),
        )
      : null,
    el("cac:PartyLegalEntity", null, t("cbc:RegistrationName", p.name)),
  );
}

function line(d: ZatcaInvoiceData, l: ZatcaInvoiceData["lines"][number]): string {
  const cur = { currencyID: d.currency };
  const net = minor(l.netAmount);
  const unit = minor(l.unitPrice);
  const gross = unit * l.quantity;
  const perUnitDiscount = l.quantity > 0 ? (gross - net) / l.quantity : 0;
  // shortcut: a line discount that doesn't divide per unit is written as one unit at its net
  // price (totals stay exact); upgrade to a line-level AllowanceCharge if ZATCA needs the split.
  const exact = Number.isInteger(perUnitDiscount);
  const qty = exact ? l.quantity : 1;
  const price = exact ? unit : net;
  const category = el(
    "cac:ClassifiedTaxCategory",
    null,
    t("cbc:ID", l.vatCategory),
    t("cbc:Percent", l.vatRate),
    el("cac:TaxScheme", null, t("cbc:ID", "VAT")),
  );
  return el(
    "cac:InvoiceLine",
    null,
    t("cbc:ID", String(l.id)),
    t("cbc:InvoicedQuantity", qty.toFixed(6), { unitCode: "PCE" }),
    t("cbc:LineExtensionAmount", l.netAmount, cur),
    el(
      "cac:TaxTotal",
      null,
      t("cbc:TaxAmount", l.vatAmount, cur),
      t("cbc:RoundingAmount", amount(net + minor(l.vatAmount)), cur),
    ),
    el("cac:Item", null, t("cbc:Name", l.name), category),
    el(
      "cac:Price",
      null,
      t("cbc:PriceAmount", amount(price), cur),
      exact && perUnitDiscount > 0
        ? el(
            "cac:AllowanceCharge",
            null,
            t("cbc:ChargeIndicator", "false"),
            t("cbc:AllowanceChargeReason", "discount"),
            t("cbc:Amount", amount(perUnitDiscount), cur),
          )
        : null,
    ),
  );
}

const docRef = (id: string, value: string) =>
  el(
    "cac:AdditionalDocumentReference",
    null,
    t("cbc:ID", id),
    el(
      "cac:Attachment",
      null,
      t("cbc:EmbeddedDocumentBinaryObject", value, { mimeCode: "text/plain" }),
    ),
  );

/**
 * The invoice document. With no `ext` / `qr` / `signature` it is the hash input (the canonical
 * form ZATCA hashes); with them, the signed document's root element.
 */
export function invoiceXml(
  d: ZatcaInvoiceData,
  x: UblExtras,
  parts: { ext?: string; qr?: string; signature?: boolean } = {},
): string {
  const cur = { currencyID: d.currency };
  const standard = d.kind === "standard";
  const rate = d.lines[0]?.vatRate ?? "0.00";
  const category = d.lines[0]?.vatCategory ?? "S";
  const noteReason = d.billingReference?.reason ?? null;
  return el(
    "Invoice",
    { xmlns: NS.inv, "xmlns:cac": NS.cac, "xmlns:cbc": NS.cbc, "xmlns:ext": NS.ext },
    parts.ext,
    t("cbc:ProfileID", "reporting:1.0"),
    t("cbc:ID", d.number),
    t("cbc:UUID", d.uuid),
    t("cbc:IssueDate", d.issueDate),
    t("cbc:IssueTime", d.issueTime),
    t("cbc:InvoiceTypeCode", String(d.typeCode), { name: d.transactionCode }),
    t("cbc:DocumentCurrencyCode", d.currency),
    t("cbc:TaxCurrencyCode", d.currency),
    d.billingReference
      ? el(
          "cac:BillingReference",
          null,
          el("cac:InvoiceDocumentReference", null, t("cbc:ID", d.billingReference.invoiceNumber)),
        )
      : null,
    el("cac:AdditionalDocumentReference", null, t("cbc:ID", "ICV"), t("cbc:UUID", String(d.icv))),
    docRef("PIH", d.previousInvoiceHash),
    parts.qr ? docRef("QR", parts.qr) : null,
    parts.signature
      ? el(
          "cac:Signature",
          null,
          t("cbc:ID", "urn:oasis:names:specification:ubl:signature:Invoice"),
          t("cbc:SignatureMethod", "urn:oasis:names:specification:ubl:dsig:enveloped:xades"),
        )
      : null,
    el("cac:AccountingSupplierParty", null, party(d.seller, false)),
    el("cac:AccountingCustomerParty", null, x.buyer ? party(x.buyer, true) : null),
    standard
      ? el("cac:Delivery", null, t("cbc:ActualDeliveryDate", x.supplyDate ?? d.issueDate))
      : null,
    el(
      "cac:PaymentMeans",
      null,
      t("cbc:PaymentMeansCode", "10"),
      noteReason && d.typeCode !== 388 ? t("cbc:InstructionNote", noteReason) : null,
    ),
    el("cac:TaxTotal", null, t("cbc:TaxAmount", d.totals.vat, cur)),
    el(
      "cac:TaxTotal",
      null,
      t("cbc:TaxAmount", d.totals.vat, cur),
      el(
        "cac:TaxSubtotal",
        null,
        t("cbc:TaxableAmount", d.totals.net, cur),
        t("cbc:TaxAmount", d.totals.vat, cur),
        el(
          "cac:TaxCategory",
          null,
          t("cbc:ID", category, { schemeAgencyID: "6", schemeID: "UN/ECE 5305" }),
          t("cbc:Percent", rate),
          category === "Z" ? t("cbc:TaxExemptionReasonCode", "VATEX-SA-35") : null,
          category === "Z" ? t("cbc:TaxExemptionReason", "Zero-rated") : null,
          el(
            "cac:TaxScheme",
            null,
            t("cbc:ID", "VAT", { schemeAgencyID: "6", schemeID: "UN/ECE 5153" }),
          ),
        ),
      ),
    ),
    el(
      "cac:LegalMonetaryTotal",
      null,
      t("cbc:LineExtensionAmount", d.totals.net, cur),
      t("cbc:TaxExclusiveAmount", d.totals.net, cur),
      t("cbc:TaxInclusiveAmount", d.totals.total, cur),
      t("cbc:AllowanceTotalAmount", "0.00", cur),
      t("cbc:PrepaidAmount", "0.00", cur),
      t("cbc:PayableAmount", d.totals.total, cur),
    ),
    ...d.lines.map((l) => line(d, l)),
  );
}

/** Invoice hash (KSA hash): base64 SHA-256 of the canonical document without signature parts. */
export const invoiceHash = (d: ZatcaInvoiceData, x: UblExtras) =>
  sha256(invoiceXml(d, x)).toString("base64");

/** The ZATCA SDK's digest form: base64 of the lowercase hex SHA-256. */
const hexDigestB64 = (s: string) => Buffer.from(sha256(s).toString("hex")).toString("base64");

/** `2024-01-31T10:00:00` (no zone), as the XAdES SigningTime. */
const signingTime = (at: Date) => at.toISOString().slice(0, 19);

function signedProperties(cert: CertFacts, at: Date): string {
  const ds = { "xmlns:ds": NS.ds };
  return el(
    "xades:SignedProperties",
    { Id: "xadesSignedProperties", "xmlns:xades": NS.xades },
    el(
      "xades:SignedSignatureProperties",
      null,
      t("xades:SigningTime", signingTime(at)),
      el(
        "xades:SigningCertificate",
        null,
        el(
          "xades:Cert",
          null,
          el(
            "xades:CertDigest",
            null,
            el("ds:DigestMethod", { Algorithm: SHA256, ...ds }),
            t("ds:DigestValue", hexDigestB64(cert.certB64), ds),
          ),
          el(
            "xades:IssuerSerial",
            null,
            t("ds:X509IssuerName", cert.issuerName, ds),
            t("ds:X509SerialNumber", cert.serialNumber, ds),
          ),
        ),
      ),
    ),
  );
}

function ublExtensions(hash: string, signature: string, cert: CertFacts, props: string): string {
  const transform = (xpath: string) =>
    el("ds:Transform", { Algorithm: XPATH }, t("ds:XPath", xpath));
  return el(
    "ext:UBLExtensions",
    null,
    el(
      "ext:UBLExtension",
      null,
      t("ext:ExtensionURI", "urn:oasis:names:specification:ubl:dsig:enveloped:xades"),
      el(
        "ext:ExtensionContent",
        null,
        el(
          "sig:UBLDocumentSignatures",
          { "xmlns:sac": NS.sac, "xmlns:sbc": NS.sbc, "xmlns:sig": NS.sig },
          el(
            "sac:SignatureInformation",
            null,
            t("cbc:ID", "urn:oasis:names:specification:ubl:signature:1"),
            t("sbc:ReferencedSignatureID", "urn:oasis:names:specification:ubl:signature:Invoice"),
            el(
              "ds:Signature",
              { Id: "signature", "xmlns:ds": NS.ds },
              el(
                "ds:SignedInfo",
                null,
                el("ds:CanonicalizationMethod", { Algorithm: C14N11 }),
                el("ds:SignatureMethod", {
                  Algorithm: "http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256",
                }),
                el(
                  "ds:Reference",
                  { Id: "invoiceSignedData", URI: "" },
                  el(
                    "ds:Transforms",
                    null,
                    transform("not(//ancestor-or-self::ext:UBLExtensions)"),
                    transform("not(//ancestor-or-self::cac:Signature)"),
                    transform(
                      "not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])",
                    ),
                    el("ds:Transform", { Algorithm: C14N11 }),
                  ),
                  el("ds:DigestMethod", { Algorithm: SHA256 }),
                  t("ds:DigestValue", hash),
                ),
                el(
                  "ds:Reference",
                  {
                    Type: "http://www.w3.org/2000/09/xmldsig#SignatureProperties",
                    URI: "#xadesSignedProperties",
                  },
                  el("ds:DigestMethod", { Algorithm: SHA256 }),
                  t("ds:DigestValue", hexDigestB64(props)),
                ),
              ),
              t("ds:SignatureValue", signature),
              el(
                "ds:KeyInfo",
                null,
                el("ds:X509Data", null, t("ds:X509Certificate", cert.certB64)),
              ),
              el(
                "ds:Object",
                null,
                el(
                  "xades:QualifyingProperties",
                  { Target: "signature", "xmlns:xades": NS.xades },
                  props,
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

export interface SignedInvoice {
  xml: string;
  /** base64 — the next invoice's PIH. */
  invoiceHash: string;
  signature: string;
  /** Phase 2 QR (tags 1–9), base64 TLV. */
  qr: string;
}

/** Hash, sign (ECDSA over the hash bytes, as the SDK does), stamp the QR, assemble the XML. */
export function signInvoice(
  d: ZatcaInvoiceData,
  x: UblExtras,
  signer: { key: KeyObject; cert: CertFacts },
  at: Date = new Date(),
): SignedInvoice {
  const hash = invoiceHash(d, x);
  const signature = signB64(Buffer.from(hash, "base64"), signer.key);
  const qr = buildZatcaQr({
    sellerName: d.seller.name,
    vatNumber: d.seller.vatNumber ?? "",
    timestamp: `${d.issueDate}T${d.issueTime}`,
    total: d.totals.total,
    vatTotal: d.totals.vat,
    invoiceHash: hash,
    signature,
    publicKey: Uint8Array.from(signer.cert.publicKeyDer),
    certificateSignature: Uint8Array.from(signer.cert.certificateSignature),
  });
  const ext = ublExtensions(hash, signature, signer.cert, signedProperties(signer.cert, at));
  return {
    xml: `<?xml version="1.0" encoding="UTF-8"?>\n${invoiceXml(d, x, { ext, qr, signature: true })}`,
    invoiceHash: hash,
    signature,
    qr,
  };
}

/**
 * Offline self-check of a document we signed: strip the three excluded parts, re-hash, compare
 * with the reference digest, and verify the signature with the embedded certificate's key.
 */
export function verifySignedInvoice(xml: string): { hashOk: boolean; signatureOk: boolean } {
  const body = xml
    .replace(/^<\?xml[^>]*\?>\n?/, "")
    .replace(/<ext:UBLExtensions>.*<\/ext:UBLExtensions>/s, "")
    .replace(/<cac:Signature>.*?<\/cac:Signature>/s, "")
    .replace(
      /<cac:AdditionalDocumentReference><cbc:ID>QR<\/cbc:ID>.*?<\/cac:AdditionalDocumentReference>/s,
      "",
    );
  const hash = sha256(body).toString("base64");
  const digest = /<ds:Reference Id="invoiceSignedData" URI="">.*?<ds:DigestValue>([^<]+)</s.exec(
    xml,
  )?.[1];
  const sig = /<ds:SignatureValue>([^<]+)</.exec(xml)?.[1] ?? "";
  const cert = /<ds:X509Certificate>([^<]+)</.exec(xml)?.[1] ?? "";
  const pub = new X509Certificate(Buffer.from(cert, "base64")).publicKey;
  return {
    hashOk: digest === hash,
    signatureOk: verify("sha256", Buffer.from(hash, "base64"), pub, Buffer.from(sig, "base64")),
  };
}
