import { Document, formatDate, Page, Path, Svg, Text, View } from "@academorix/pdf";

import {
  brandFonts,
  FONT_STACKS,
  PDF_COLORS as C,
  Wordmark,
  type PdfLang,
} from "../../../lib/pdf-brand";

/*
 * A signed form as a PDF: the academy and form name on the brand's night band, who it is for and
 * who signed when, the exact text that was signed, the signature (typed name + the drawn stroke)
 * and the evidence block (form version, request id, SHA-256 of the signed text, whether it still
 * matches). Latin digits in both languages; Arabic mirrors the page (RTL). Pure: data in, element
 * out; `renderSignedFormPdf` (signed-form-pdf.ts) loads the fonts. Nothing here is stored: the
 * PDF is rebuilt from the immutable signature + template version on every request.
 */

export type SignedFormLang = PdfLang;

export interface SignedFormPdfData {
  academyName: string;
  /** `sgr_…` public id of the signature request. */
  requestId: string;
  title: string;
  templateVersion: number;
  athleteName: string;
  /** The filled form text exactly as it was shown to the signer. */
  text: string;
  signerName: string;
  typedName: string;
  /** The drawn stroke, in the signature pad's 300 × 100 box. */
  drawnSvgPath: string;
  /** ISO instant. */
  signedAt: string;
  /** `YYYY-MM-DD` or null when it stays valid until the template changes. */
  validUntil: string | null;
  /** SHA-256 recorded at signing. */
  documentHash: string;
  /** Whether re-hashing today's stored text reproduces `documentHash`. */
  hashMatches: boolean;
}

const T = {
  en: {
    signedForm: "Signed form",
    forAthlete: "Athlete",
    signedBy: "Signed by",
    signedOn: "Signed on",
    validUntil: "Valid until",
    untilChanged: "Until the form changes",
    version: "Form version",
    signature: "Signature",
    typedName: "Typed name",
    evidence: "Signing record",
    request: "Request",
    hash: "SHA-256 of the signed text",
    verified: "The stored text still matches this hash.",
    mismatch: "The stored text does not match this hash. Contact the academy before relying on it.",
    poweredBy: "Powered by",
    page: (n: number, of: number) => `Page ${n} of ${of}`,
  },
  ar: {
    signedForm: "نموذج موقّع",
    forAthlete: "اللاعب",
    signedBy: "وقّعه",
    signedOn: "تاريخ التوقيع",
    validUntil: "صالح حتى",
    untilChanged: "حتى يتغيّر النموذج",
    version: "إصدار النموذج",
    signature: "التوقيع",
    typedName: "الاسم المكتوب",
    evidence: "سجل التوقيع",
    request: "الطلب",
    hash: "بصمة SHA-256 للنص الموقّع",
    verified: "النص المحفوظ ما زال مطابقاً لهذه البصمة.",
    mismatch: "النص المحفوظ لا يطابق هذه البصمة. تواصل مع الأكاديمية قبل الاعتماد عليه.",
    poweredBy: "بدعم من",
    page: (n: number, of: number) => `صفحة ${n} من ${of}`,
  },
} as const;

/** Paragraphs of a plain-text form: blank lines separate them, single newlines stay inside. */
export function paragraphs(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** `15 Oct 2026, 09:30 UTC` — the signing instant, Latin digits, always UTC so it never shifts. */
export function signedAtLabel(iso: string, lang: SignedFormLang): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(new Date(iso));
  return `${formatDate(iso, lang)}, ${time} UTC`;
}

export const signedFormFonts = brandFonts;

export function SignedFormDocument({
  data,
  lang,
}: {
  data: SignedFormPdfData;
  lang: SignedFormLang;
}) {
  const t = T[lang];
  const rtl = lang === "ar";
  const body = FONT_STACKS[lang].body;
  const display = FONT_STACKS[lang].display;
  const row = rtl ? "row-reverse" : "row";
  const start = rtl ? "right" : "left";
  const end = rtl ? "left" : "right";

  const meta: [string, string][] = [
    [t.forAthlete, data.athleteName],
    [t.signedBy, data.signerName],
    [t.signedOn, signedAtLabel(data.signedAt, lang)],
    [t.validUntil, data.validUntil ? formatDate(data.validUntil, lang) : t.untilChanged],
    [t.version, String(data.templateVersion)],
  ];

  return (
    <Document title={`${t.signedForm} · ${data.title}`} language={lang} creator="Academorix">
      <Page
        size="A4"
        style={{
          backgroundColor: C.paper,
          color: C.ink,
          fontFamily: body,
          fontSize: 10,
          paddingTop: 36,
          paddingBottom: 80,
        }}
      >
        <View
          style={{
            backgroundColor: C.night,
            borderBottomWidth: 4,
            borderBottomColor: C.volt,
            paddingVertical: 28,
            marginTop: -36,
            paddingHorizontal: 45,
            flexDirection: row,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: body,
                fontWeight: 700,
                fontSize: 14,
                color: C.chalk,
                textAlign: start,
              }}
            >
              {data.academyName}
            </Text>
            <Text style={{ fontSize: 9, color: C.chalk, marginTop: 3, textAlign: start }}>
              {data.title}
            </Text>
          </View>
          <View style={{ alignItems: rtl ? "flex-start" : "flex-end" }}>
            <Text
              style={{
                fontFamily: display,
                fontWeight: rtl ? 700 : 900,
                fontStyle: rtl ? "normal" : "italic",
                fontSize: rtl ? 20 : 22,
                color: C.chalk,
                textTransform: rtl ? "none" : "uppercase",
              }}
            >
              {t.signedForm}
            </Text>
          </View>
        </View>

        <View style={{ paddingHorizontal: 45, paddingTop: 26 }}>
          <View style={{ marginBottom: 20 }}>
            {meta.map(([k, v]) => (
              <View key={k} style={{ flexDirection: row, marginBottom: 3 }}>
                <Text style={{ width: 90, color: C.muted, textAlign: start }}>{k}</Text>
                <Text style={{ flex: 1, textAlign: start }}>{v}</Text>
              </View>
            ))}
          </View>

          <View style={{ borderTopWidth: 1, borderTopColor: C.separator, paddingTop: 16 }}>
            {paragraphs(data.text).map((p, i) => (
              <Text key={i} style={{ lineHeight: 1.6, marginBottom: 9, textAlign: start }}>
                {p}
              </Text>
            ))}
          </View>

          <View wrap={false} style={{ marginTop: 22 }}>
            <Text
              style={{
                color: C.muted,
                fontSize: 8,
                fontWeight: 700,
                marginBottom: 6,
                textAlign: start,
              }}
            >
              {t.signature}
            </Text>
            <View
              style={{
                borderWidth: 1,
                borderColor: C.separator,
                backgroundColor: "#FFFFFF",
                padding: 8,
                width: 300,
                alignSelf: rtl ? "flex-end" : "flex-start",
              }}
            >
              <Svg viewBox="0 0 300 100" style={{ width: 284, height: 95 }}>
                <Path
                  d={data.drawnSvgPath}
                  stroke={C.ink}
                  strokeWidth={2.2}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            <View style={{ flexDirection: row, marginTop: 8 }}>
              <Text style={{ width: 90, color: C.muted, textAlign: start }}>{t.typedName}</Text>
              <Text style={{ flex: 1, fontWeight: 700, textAlign: start }}>{data.typedName}</Text>
            </View>
          </View>

          <View wrap={false} style={{ marginTop: 22, padding: 12, backgroundColor: C.panel }}>
            <Text
              style={{
                color: C.muted,
                fontSize: 8,
                fontWeight: 700,
                marginBottom: 4,
                textAlign: start,
              }}
            >
              {t.evidence}
            </Text>
            <View style={{ flexDirection: row, marginBottom: 2 }}>
              <Text style={{ width: 90, color: C.muted, fontSize: 8.5, textAlign: start }}>
                {t.request}
              </Text>
              <Text style={{ flex: 1, fontSize: 8.5, textAlign: start }}>{data.requestId}</Text>
            </View>
            <View style={{ flexDirection: row, marginBottom: 4 }}>
              <Text style={{ width: 90, color: C.muted, fontSize: 8.5, textAlign: start }}>
                {t.hash}
              </Text>
              <Text style={{ flex: 1, fontSize: 8, textAlign: start }}>{data.documentHash}</Text>
            </View>
            <Text
              style={{
                fontSize: 8.5,
                fontWeight: 700,
                textAlign: start,
                color: data.hashMatches ? C.ink : "#B3261E",
              }}
            >
              {data.hashMatches ? t.verified : t.mismatch}
            </Text>
          </View>
        </View>

        <View
          fixed
          style={{
            position: "absolute",
            bottom: 34,
            [start]: 45,
            [end]: 45,
            flexDirection: row,
            justifyContent: "space-between",
            alignItems: "center",
            borderTopWidth: 1,
            borderTopColor: C.separator,
            paddingTop: 10,
          }}
        >
          <View style={{ flexDirection: row, alignItems: "center", gap: 6 }}>
            <Text style={{ fontSize: 8, color: C.muted }}>{t.poweredBy}</Text>
            <Wordmark variant={`${lang}-light`} height={14} />
          </View>
          <Text
            style={{ fontSize: 8, color: C.muted }}
            render={({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
              t.page(pageNumber, totalPages)
            }
          />
        </View>
      </Page>
    </Document>
  );
}
