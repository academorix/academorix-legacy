import { processExtraction, reviewState } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isoDate, minorUnits, textractProvider } from "./textract";

/*
 * The Textract adapter (row 12.13, ADR 0024): a stub fetch stands in for AWS (no credential, no
 * network). Checks the signed request, the mapping of each API onto contract keys, the money and
 * date normalisation, and that an AWS error carries its type only.
 */

const creds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "not-a-real-secret" };
const NOW = new Date("2026-10-23T10:00:00Z");
const jpeg = { bytes: new Uint8Array([1, 2, 3]), contentType: "image/jpeg" };

function stub(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, provider: textractProvider(creds, fetchImpl, () => NOW) };
}

const det = (
  Text: string,
  Confidence = 98,
  NormalizedValue?: { Value: string; ValueType: string },
) => ({
  Text,
  Confidence,
  ...(NormalizedValue ? { NormalizedValue } : {}),
});

const TD3 = [
  "P<UTOERIKSSON<<ANNA<MARIA".padEnd(44, "<"),
  "L898902C36UTO7408122F1204159ZE184226B<<<<<10",
];

describe("textract adapter", () => {
  it("signs AnalyzeID with SigV4 for textract in eu-west-1 and maps a passport", async () => {
    const { calls, provider } = stub({
      IdentityDocuments: [
        {
          IdentityDocumentFields: [
            { Type: { Text: "FIRST_NAME" }, ValueDetection: det("ANNA") },
            { Type: { Text: "MIDDLE_NAME" }, ValueDetection: det("MARIA", 96) },
            { Type: { Text: "LAST_NAME" }, ValueDetection: det("ERIKSSON") },
            { Type: { Text: "DOCUMENT_NUMBER" }, ValueDetection: det("L898902C3", 70) },
            {
              Type: { Text: "DATE_OF_BIRTH" },
              ValueDetection: det("12 AUG 1974", 97, {
                Value: "1974-08-12T00:00:00",
                ValueType: "Date",
              }),
            },
            {
              Type: { Text: "EXPIRATION_DATE" },
              ValueDetection: det("15 APR 2012", 97, {
                Value: "2012-04-15T00:00:00",
                ValueType: "Date",
              }),
            },
            { Type: { Text: "MRZ_CODE" }, ValueDetection: det(TD3.join("\n"), 99) },
            { Type: { Text: "PLACE_OF_BIRTH" }, ValueDetection: det("ZENITH") },
          ],
        },
      ],
    });

    const raw = await provider.extract({ kind: "passport", ...jpeg });

    const { url, init } = calls[0]!;
    const headers = init.headers as Record<string, string>;
    expect(url).toBe("https://textract.eu-west-1.amazonaws.com/");
    expect(headers["x-amz-target"]).toBe("Textract.AnalyzeID");
    expect(headers["authorization"]).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261023\/eu-west-1\/textract\/aws4_request, ?SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-target,Signature=[0-9a-f]{64}$/,
    );
    expect(JSON.parse(init.body as string)).toEqual({ DocumentPages: [{ Bytes: "AQID" }] });

    // Only contract keys, never the place of birth or a raw payload.
    expect(raw.fields.map((f) => f.key).sort()).toEqual(
      ["birth_date", "document_number", "expiry_date", "given_names", "surname"].sort(),
    );
    expect(raw.fields.find((f) => f.key === "given_names")).toMatchObject({
      value: "ANNA MARIA",
      confidence: 0.96,
    });
    expect(raw.mrzLines).toEqual(TD3);

    // The MRZ vouches for the doubtful number and fills nationality / issuing country / sex.
    const fields = processExtraction("passport", raw, NOW);
    expect(fields.find((f) => f.key === "document_number")).toMatchObject({
      value: "L898902C3",
      confidence: 0.99,
    });
    expect(fields.find((f) => f.key === "nationality")).toMatchObject({
      value: "UTO",
      source: "mrz",
    });
    expect(reviewState("passport", fields).canConfirm).toBe(true);
  });

  it("maps AnalyzeExpense onto invoice fields in minor units", async () => {
    const aed = { Code: "AED", Confidence: 95 };
    const { calls, provider } = stub({
      ExpenseDocuments: [
        {
          SummaryFields: [
            { Type: { Text: "VENDOR_NAME" }, ValueDetection: det("Desert Sports LLC") },
            { Type: { Text: "VENDOR_NAME" }, ValueDetection: det("Desert", 40) },
            { Type: { Text: "INVOICE_RECEIPT_ID" }, ValueDetection: det("INV-0042") },
            { Type: { Text: "INVOICE_RECEIPT_DATE" }, ValueDetection: det("05/10/2026") },
            { Type: { Text: "SUBTOTAL" }, ValueDetection: det("1,000.00"), Currency: aed },
            { Type: { Text: "TAX" }, ValueDetection: det("50.00"), Currency: aed },
            { Type: { Text: "TOTAL" }, ValueDetection: det("AED 1,050.00"), Currency: aed },
          ],
        },
      ],
    });

    const raw = await provider.extract({ kind: "invoice", ...jpeg });

    expect((calls[0]!.init.headers as Record<string, string>)["x-amz-target"]).toBe(
      "Textract.AnalyzeExpense",
    );
    const by = Object.fromEntries(raw.fields.map((f) => [f.key, f.value]));
    expect(by).toEqual({
      currency: "AED",
      supplier_name: "Desert Sports LLC",
      invoice_number: "INV-0042",
      issued_on: "2026-10-05",
      subtotal: "100000",
      tax: "5000",
      total: "105000",
    });
    const review = reviewState("invoice", processExtraction("invoice", raw, NOW));
    expect(review).toEqual({ attention: [], canConfirm: true });
  });

  it("without a currency, amounts stay below the review bar", async () => {
    const { provider } = stub({
      ExpenseDocuments: [
        {
          SummaryFields: [
            { Type: { Text: "VENDOR_NAME" }, ValueDetection: det("Kiosk") },
            { Type: { Text: "TOTAL" }, ValueDetection: det("12.50") },
          ],
        },
      ],
    });
    const raw = await provider.extract({ kind: "receipt", ...jpeg });
    expect(raw.fields.find((f) => f.key === "merchant_name")?.value).toBe("Kiosk");
    expect(raw.fields.some((f) => f.key === "supplier_name")).toBe(false);
    const total = raw.fields.find((f) => f.key === "total")!;
    expect(total.value).toBe("1250");
    expect(total.confidence).toBeLessThan(0.9);
  });

  it("asks AnalyzeDocument queries for a certificate and takes the best answer", async () => {
    const { calls, provider } = stub({
      Blocks: [
        {
          Id: "q1",
          BlockType: "QUERY",
          Query: { Alias: "holder_name" },
          Relationships: [{ Type: "ANSWER", Ids: ["a1", "a2"] }],
        },
        { Id: "a1", BlockType: "QUERY_RESULT", Text: "Omar Haddad", Confidence: 93 },
        { Id: "a2", BlockType: "QUERY_RESULT", Text: "O. Haddad", Confidence: 41 },
        {
          Id: "q2",
          BlockType: "QUERY",
          Query: { Alias: "issued_on" },
          Relationships: [{ Type: "ANSWER", Ids: ["a3"] }],
        },
        { Id: "a3", BlockType: "QUERY_RESULT", Text: "3 March 2025", Confidence: 91 },
        {
          Id: "q3",
          BlockType: "QUERY",
          Query: { Alias: "not_ours" },
          Relationships: [{ Type: "ANSWER", Ids: ["a1"] }],
        },
      ],
    });

    const raw = await provider.extract({ kind: "certificate", ...jpeg });

    const sent = JSON.parse(calls[0]!.init.body as string);
    expect(sent.FeatureTypes).toEqual(["QUERIES"]);
    expect(sent.QueriesConfig.Queries.map((q: { Alias: string }) => q.Alias)).toContain(
      "reference",
    );
    expect(raw.fields).toEqual([
      { key: "holder_name", value: "Omar Haddad", confidence: 0.93, source: "engine" },
      { key: "issued_on", value: "2025-03-03", confidence: 0.91, source: "engine" },
    ]);
  });

  it("an AWS error carries its type only; an unsupported file never reaches AWS", async () => {
    const { calls, provider } = stub(
      { __type: "com.amazonaws#AccessDeniedException", message: "user x" },
      400,
    );
    await expect(provider.extract({ kind: "passport", ...jpeg })).rejects.toThrow(
      "textract AnalyzeID 400 AccessDeniedException",
    );
    await expect(
      provider.extract({ kind: "receipt", bytes: jpeg.bytes, contentType: "image/heic" }),
    ).rejects.toThrow(/unsupported content type/);
    expect(calls).toHaveLength(1);
  });
});

describe("normalisation", () => {
  it("reads printed dates day-first, month names, and ISO", () => {
    expect(isoDate("2026-10-05")).toBe("2026-10-05");
    expect(isoDate("5/10/2026")).toBe("2026-10-05");
    expect(isoDate("05 OCT 2026")).toBe("2026-10-05");
    expect(isoDate("October 5th")).toBe("October 5th");
  });

  it("turns printed amounts into integer minor units, never a float", () => {
    expect(minorUnits("1,234.56", "AED")).toBe("123456");
    expect(minorUnits("1.234,56", "AED")).toBe("123456");
    expect(minorUnits("1,234", "AED")).toBe("123400");
    expect(minorUnits("12.5", "AED")).toBe("1250");
    expect(minorUnits("KWD 3.250", "KWD")).toBe("3250");
    expect(minorUnits("-20.00", "USD")).toBe("-2000");
    expect(minorUnits("n/a", "AED")).toBeNull();
  });
});
