import { processExtraction } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  CERTIFICATE_QUERIES,
  fromAnalyzeExpense,
  fromAnalyzeId,
  fromQueries,
  parseAmount,
  parseDate,
  textractProvider,
} from "../textract.driver";

/*
 * The Textract adapter (row 12.13, ADR 0024): Textract-shaped responses map to contract keys with
 * a 0–1 confidence, amounts become integer minor units, a reinterpreted date drops below the
 * review threshold, and the request is SigV4-signed for `textract` in the target region. No real
 * credential or network: the fetch is a fake and the keys are AWS's documentation examples.
 */

const idField = (type: string, text: string, confidence = 98, normalized?: string) => ({
  Type: { Text: type },
  ValueDetection: {
    Text: text,
    Confidence: confidence,
    ...(normalized ? { NormalizedValue: { Value: normalized, ValueType: "Date" } } : {}),
  },
});

const MRZ = [
  "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
  "L898902C36UTO7408122F1204159ZE184226B<<<<<10",
];

const analyzeId = {
  IdentityDocuments: [
    {
      IdentityDocumentFields: [
        idField("FIRST_NAME", "ANNA", 99),
        idField("MIDDLE_NAME", "MARIA", 91),
        idField("LAST_NAME", "ERIKSSON"),
        idField("DOCUMENT_NUMBER", "L898902C3", 72),
        idField("DATE_OF_BIRTH", "12 AUG 1974", 97, "1974-08-12T00:00:00"),
        idField("EXPIRATION_DATE", "15/04/2012", 95),
        idField("PLACE_OF_BIRTH", "ZENITH"),
        idField("MRZ_CODE", MRZ.join("\n"), 99),
      ],
    },
  ],
};

describe("textract mapping", () => {
  it("AnalyzeID → identity keys, joined given names, normalised dates and the MRZ lines", () => {
    const r = fromAnalyzeId(analyzeId);
    const by = Object.fromEntries(r.fields.map((f) => [f.key, f]));
    expect(by.surname).toMatchObject({ value: "ERIKSSON", confidence: 0.98, source: "engine" });
    expect(by.given_names).toMatchObject({ value: "ANNA MARIA", confidence: 0.91 });
    expect(by.document_number?.confidence).toBe(0.72);
    expect(by.birth_date?.value).toBe("1974-08-12");
    // Printed day-first, no normalised value: read, but below the review threshold.
    expect(by.expiry_date).toMatchObject({ value: "2012-04-15", confidence: 0.8 });
    expect(by).not.toHaveProperty("PLACE_OF_BIRTH");
    expect(r.mrzLines).toEqual(MRZ);
    // Nothing of the Textract payload survives.
    expect(JSON.stringify(r)).not.toContain("IdentityDocumentFields");
  });

  it("the MRZ then vouches for the document number and fills nationality / sex", () => {
    const fields = processExtraction("passport", fromAnalyzeId(analyzeId), new Date("2010-01-01"));
    const by = Object.fromEntries(fields.map((f) => [f.key, f]));
    expect(by.document_number).toMatchObject({ value: "L898902C3", confidence: 0.99 });
    expect(by.nationality).toMatchObject({ value: "UTO", source: "mrz" });
    expect(by.sex?.value).toBe("F");
  });

  it("AnalyzeExpense → money in integer minor units with the document's currency", () => {
    const sf = (type: string, text: string, currency?: string, confidence = 96) => ({
      Type: { Text: type, Confidence: 99 },
      ValueDetection: { Text: text, Confidence: confidence },
      ...(currency ? { Currency: { Code: currency, Confidence: 93 } } : {}),
    });
    const res = {
      ExpenseDocuments: [
        {
          SummaryFields: [
            sf("VENDOR_NAME", "Al Noor Sports LLC"),
            sf("INVOICE_RECEIPT_ID", "INV-2041"),
            sf("INVOICE_RECEIPT_DATE", "2026-10-03"),
            sf("DUE_DATE", "17/10/2026"),
            sf("SUBTOTAL", "AED 1,200.00", "AED"),
            sf("TAX", "60.00", "AED"),
            sf("TOTAL", "AED 1,260.00", "AED"),
            sf("TOTAL", "1260", "AED", 40),
          ],
        },
      ],
    };
    const by = Object.fromEntries(fromAnalyzeExpense(res, "invoice").fields.map((f) => [f.key, f]));
    expect(by.supplier_name?.value).toBe("Al Noor Sports LLC");
    expect(by.invoice_number?.value).toBe("INV-2041");
    expect(by.currency).toMatchObject({ value: "AED", confidence: 0.93 });
    expect(by.subtotal?.value).toBe("120000");
    expect(by.tax?.value).toBe("6000");
    expect(by.total).toMatchObject({ value: "126000", confidence: 0.96 }); // the surer read wins
    expect(by.issued_on).toMatchObject({ value: "2026-10-03", confidence: 0.96 });
    expect(by.due_on).toMatchObject({ value: "2026-10-17", confidence: 0.8 });
    // A receipt names the merchant and has no invoice number.
    const receipt = fromAnalyzeExpense(res, "receipt").fields.map((f) => f.key);
    expect(receipt).toContain("merchant_name");
    expect(receipt).not.toContain("invoice_number");
  });

  it("an amount without a currency is kept but sent to review", () => {
    const res = {
      ExpenseDocuments: [
        {
          SummaryFields: [
            { Type: { Text: "TOTAL" }, ValueDetection: { Text: "45.50", Confidence: 99 } },
          ],
        },
      ],
    };
    const [total] = fromAnalyzeExpense(res, "receipt").fields;
    expect(total).toMatchObject({ key: "total", value: "4550", confidence: 0.8 });
  });

  it("certificate queries map by alias; unknown aliases are dropped", () => {
    const res = {
      Blocks: [
        {
          BlockType: "QUERY",
          Query: { Alias: "holder_name" },
          Relationships: [{ Type: "ANSWER", Ids: ["a1"] }],
        },
        {
          BlockType: "QUERY",
          Query: { Alias: "issued_on" },
          Relationships: [{ Type: "ANSWER", Ids: ["a2"] }],
        },
        {
          BlockType: "QUERY",
          Query: { Alias: "secret" },
          Relationships: [{ Type: "ANSWER", Ids: ["a3"] }],
        },
        { BlockType: "QUERY_RESULT", Id: "a1", Text: "Omar Haddad", Confidence: 94 },
        { BlockType: "QUERY_RESULT", Id: "a2", Text: "3 March 2025", Confidence: 97 },
        { BlockType: "QUERY_RESULT", Id: "a3", Text: "x", Confidence: 99 },
      ],
    };
    const by = Object.fromEntries(fromQueries(res).fields.map((f) => [f.key, f]));
    expect(by.holder_name).toMatchObject({ value: "Omar Haddad", confidence: 0.94 });
    expect(by.issued_on).toMatchObject({ value: "2025-03-03", confidence: 0.8 });
    expect(Object.keys(by)).toEqual(["holder_name", "issued_on"]);
  });
});

describe("textract parsing", () => {
  it.each([
    ["2026-10-03", "2026-10-03", false],
    ["2026/1/9", "2026-01-09", false],
    ["03/04/2026", "2026-04-03", true],
    ["03.04.26", "2026-04-03", true],
    ["Apr 15th, 2026", "2026-04-15", true],
  ])("date %s → %s", (raw, iso, guessed) => {
    expect(parseDate(raw)).toEqual({ iso, guessed });
  });

  it("refuses impossible and unreadable dates", () => {
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("2026-13-01")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });

  it.each([
    ["AED 1,234.50", "AED", "123450"],
    ["1.234,50 €", "EUR", "123450"],
    ["1,234", "AED", "123400"],
    ["KWD 12.345", "KWD", "12345"],
    ["(25.00)", "AED", "-2500"],
    ["250", "SAR", "25000"],
  ])("amount %s %s → %s minor units", (raw, currency, minor) => {
    expect(parseAmount(raw, currency)).toBe(minor);
  });

  it("an amount with no digits is null", () => {
    expect(parseAmount("N/A", "AED")).toBeNull();
  });
});

describe("textract request", () => {
  const target = {
    region: "eu-west-1",
    // AWS's documentation example credentials, not a real key.
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  };
  const at = () => new Date("2026-10-23T08:00:00Z");

  it("signs a JSON call to the regional endpoint with the action's target", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const provider = textractProvider(
      target,
      async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(analyzeId), { status: 200 });
      },
      at,
    );
    const out = await provider.extract({
      kind: "passport",
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "image/jpeg",
    });
    expect(out.fields.length).toBeGreaterThan(0);
    const [call] = calls;
    expect(call?.url).toBe("https://textract.eu-west-1.amazonaws.com/");
    const h = call?.init.headers as Record<string, string>;
    expect(h["x-amz-target"]).toBe("Textract.AnalyzeID");
    expect(h["content-type"]).toBe("application/x-amz-json-1.1");
    expect(h["x-amz-date"]).toBe("20261023T080000Z");
    expect(h.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261023\/eu-west-1\/textract\/aws4_request,SignedHeaders=content-type;host;x-amz-date;x-amz-target,Signature=[0-9a-f]{64}$/,
    );
    expect(JSON.parse(String(call?.init.body))).toEqual({ DocumentPages: [{ Bytes: "AQID" }] });
  });

  it("asks the certificate queries through AnalyzeDocument", async () => {
    let body: unknown;
    const provider = textractProvider(
      target,
      async (_url, init) => {
        body = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ Blocks: [] }), { status: 200 });
      },
      at,
    );
    await provider.extract({
      kind: "certificate",
      bytes: new Uint8Array([0]),
      contentType: "application/pdf",
    });
    expect(body).toMatchObject({
      FeatureTypes: ["QUERIES"],
      QueriesConfig: { Queries: CERTIFICATE_QUERIES },
    });
  });

  it("an engine error names the action, status and type, never the message", async () => {
    const provider = textractProvider(
      target,
      async () =>
        new Response(
          JSON.stringify({
            __type: "com.amazonaws.textract#UnsupportedDocumentException",
            message: "ERIKSSON ANNA",
          }),
          { status: 400 },
        ),
      at,
    );
    const err = await provider
      .extract({ kind: "receipt", bytes: new Uint8Array([0]), contentType: "image/png" })
      .catch((e: Error) => e);
    expect(String(err)).toBe("Error: textract AnalyzeExpense 400 UnsupportedDocumentException");
  });
});
