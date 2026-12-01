import {
  Document,
  Page,
  registerFonts,
  renderPdf,
  Text,
  View,
  type FontFace,
} from "@academorix/pdf";

import { FONT_DATA } from "../../../../../../../academorix/money/commerce/src/modules/pdf/functions/font-data.function";
import type { CertificateLine, CertificateModel } from "./erasure-certificate-model.function";

/*
 * The certificate of erasure as a PDF (ACA-854): one A4 portrait document, plain and factual.
 * The brand fonts are the invoice's (SIL OFL, embedded); an Arabic academy name falls back to
 * Tajawal per glyph. Built in memory, then stored through platform/files.
 */

const INK = "#1F211C";
const MUTED = "#5C6157";
const RULE = "#D9DCD2";
const BODY = ["Barlow", "Tajawal-ar"];

const face = (family: string, key: string, weight = 400) =>
  ({
    family,
    data: new Uint8Array(Buffer.from(FONT_DATA[key]!, "base64")),
    weight,
    style: "normal",
  }) satisfies FontFace;

const fonts = (): FontFace[] => [
  face("Barlow", "barlow-latin-400", 400),
  face("Barlow", "barlow-latin-600", 600),
  face("Barlow", "barlow-latin-700", 700),
  face("Tajawal-ar", "tajawal-arabic-400", 400),
  face("Tajawal-ar", "tajawal-arabic-700", 600),
  face("Tajawal-ar", "tajawal-arabic-700", 700),
];

function Section({ title, lines }: { title: string; lines: CertificateLine[] }) {
  return (
    <View style={{ marginTop: 18 }}>
      <Text style={{ fontFamily: BODY, fontWeight: 600, fontSize: 11, color: INK }}>{title}</Text>
      <View
        style={{ marginTop: 6, borderTopWidth: 1, borderTopColor: RULE, borderTopStyle: "solid" }}
      >
        {lines.map((l) => (
          <View
            key={`${title}:${l.label}`}
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              paddingVertical: 3,
              borderBottomWidth: 1,
              borderBottomColor: RULE,
              borderBottomStyle: "solid",
            }}
          >
            <Text style={{ fontFamily: BODY, fontSize: 9, color: INK }}>{l.label}</Text>
            <Text style={{ fontFamily: BODY, fontSize: 9, color: MUTED, maxWidth: 320 }}>
              {l.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** The certificate's PDF bytes. */
export async function renderErasureCertificatePdf(m: CertificateModel): Promise<Uint8Array> {
  registerFonts(fonts());
  return renderPdf(
    <Document title={m.title}>
      <Page size="A4" style={{ padding: 40, backgroundColor: "#FFFFFF" }}>
        <Text style={{ fontFamily: BODY, fontWeight: 700, fontSize: 20, color: INK }}>
          {m.title}
        </Text>
        <Text style={{ fontFamily: BODY, fontWeight: 600, fontSize: 13, color: INK, marginTop: 8 }}>
          {m.academyName}
        </Text>
        <Section title="Stages" lines={m.stages} />
        <Section title="Erasure receipts (service, date)" lines={m.receipts} />
        {m.carveOuts.length ? (
          <Section
            title="Records kept for their legal periods (service, tables)"
            lines={m.carveOuts}
          />
        ) : null}
        <View style={{ marginTop: 18 }}>
          {m.footer.map((f) => (
            <Text key={f} style={{ fontFamily: BODY, fontSize: 9, color: MUTED, marginTop: 4 }}>
              {f}
            </Text>
          ))}
        </View>
      </Page>
    </Document>,
  );
}
