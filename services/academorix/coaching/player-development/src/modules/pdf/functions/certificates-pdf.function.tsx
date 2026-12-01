import {
  Document,
  Page,
  registerFonts,
  renderPdf,
  Text,
  View,
  type FontFace,
} from "@academorix/pdf";

import { FONT_DATA } from "../../../../../../money/commerce/src/modules/pdf/functions/font-data.function";
import type { CertificateViewWire } from "../../development/functions/wire.function";

/*
 * Award certificates as one printable PDF (row 2.34): one landscape A4 page per certificate,
 * framed in the template's accent. The brand fonts are the ones the invoice uses (SIL OFL,
 * embedded); a Latin name renders in Barlow and an Arabic one falls back to Tajawal per glyph.
 * Built in memory per request, never stored.
 */

// sRGB renderings of the console's certificate tokens (styles.css `--certificate-*`).
const ACCENT: Record<string, string> = {
  gold: "#C9A227",
  silver: "#9AA4AD",
  bronze: "#B87333",
  navy: "#1F3A5F",
};
const INK = "#1F211C";
const MUTED = "#5C6157";
const PAPER = "#FAFBF6";

const BODY = ["Barlow", "Tajawal-ar"];
const DISPLAY = ["BarlowCondensed", "Tajawal-ar"];

const face = (family: string, key: string, weight = 400, style: "normal" | "italic" = "normal") =>
  ({
    family,
    data: new Uint8Array(Buffer.from(FONT_DATA[key]!, "base64")),
    weight,
    style,
  }) satisfies FontFace;

/*
 * Every family in a stack must resolve for every weight and style a style asks for, or react-pdf
 * throws before it falls back per glyph (a 500). Arabic has no italic: the display style's
 * 900 italic resolves in Tajawal to the upright 700 face registered under "italic" too, so an
 * Arabic title prints bold and upright.
 */
const certificateFonts = (): FontFace[] => [
  face("Barlow", "barlow-latin-400", 400),
  face("Barlow", "barlow-latin-600", 600),
  face("Barlow", "barlow-latin-700", 700),
  face("BarlowCondensed", "barlow-condensed-latin-900-italic", 900, "italic"),
  face("Tajawal-ar", "tajawal-arabic-400", 400),
  face("Tajawal-ar", "tajawal-arabic-700", 700),
  face("Tajawal-ar", "tajawal-arabic-400", 400, "italic"),
  face("Tajawal-ar", "tajawal-arabic-700", 700, "italic"),
  face("Tajawal-ar", "tajawal-arabic-700", 900, "italic"),
];

function CertificatePage({ c }: { c: CertificateViewWire }) {
  const accent = ACCENT[c.accent] ?? ACCENT.gold!;
  const meta = [c.level, c.period].filter(Boolean).join(" · ");
  return (
    <Page size="A4" orientation="landscape" style={{ backgroundColor: PAPER, padding: 28 }}>
      <View
        style={{
          flexGrow: 1,
          borderWidth: 6,
          borderColor: accent,
          borderStyle: "solid",
          padding: 36,
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Text
          style={{
            fontFamily: BODY,
            fontSize: 12,
            fontWeight: 600,
            letterSpacing: 2,
            color: MUTED,
            textTransform: "uppercase",
          }}
        >
          {c.academyName}
        </Text>
        <View style={{ alignItems: "center" }}>
          <Text
            style={{
              fontFamily: DISPLAY,
              fontWeight: 900,
              fontStyle: "italic",
              fontSize: 40,
              color: accent,
              textAlign: "center",
            }}
          >
            {c.title}
          </Text>
          <Text
            style={{
              fontFamily: BODY,
              fontWeight: 700,
              fontSize: 30,
              color: INK,
              marginTop: 18,
              textAlign: "center",
            }}
          >
            {c.recipientName}
          </Text>
          <Text
            style={{
              fontFamily: BODY,
              fontSize: 14,
              color: INK,
              marginTop: 14,
              maxWidth: 520,
              lineHeight: 1.5,
              textAlign: "center",
            }}
          >
            {c.body}
          </Text>
          <Text
            style={{
              fontFamily: BODY,
              fontWeight: 600,
              fontSize: 13,
              color: INK,
              marginTop: 12,
            }}
          >
            {meta ? `${c.awardName} · ${meta}` : c.awardName}
          </Text>
        </View>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignSelf: "stretch",
          }}
        >
          <Text style={{ fontFamily: BODY, fontSize: 10, color: MUTED }}>{c.issuedOn}</Text>
          <Text style={{ fontFamily: BODY, fontSize: 10, color: MUTED }}>{`#${c.code}`}</Text>
        </View>
      </View>
    </Page>
  );
}

/** Every certificate in `certs`, one page each, as PDF bytes. */
export async function renderCertificatesPdf(
  certs: readonly CertificateViewWire[],
): Promise<Uint8Array> {
  registerFonts(certificateFonts());
  return renderPdf(
    <Document title="Certificates">
      {certs.map((c) => (
        <CertificatePage key={c.awardId} c={c} />
      ))}
    </Document>,
  );
}
