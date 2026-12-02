import {
  Document,
  Image,
  Page,
  registerFonts,
  renderPdf,
  Text,
  View,
  type FontFace,
} from "@academorix/pdf";

import { FONT_DATA } from "../../../../../../pay/commerce/src/modules/pdf/functions/font-data.function";
import type { InvoicePdfData } from "../../../../../../pay/commerce/src/modules/pdf/functions/invoice-document.function";
import type { CertificateViewWire } from "../../development/functions/wire.function";

/*
 * Award certificates as one printable PDF (row 2.34): one landscape A4 page per certificate,
 * framed in the template's accent. The brand fonts are the ones the invoice uses (SIL OFL,
 * embedded); a Latin name renders in Barlow and an Arabic one falls back to Tajawal per glyph.
 * Spec 057 §4.5 / V.19 (ACA-2517): an entitled academy's certificate carries its letterhead
 * (logo, name, a rule in the academy's colour), the same answer the invoice letterhead reads;
 * without one the page keeps the academy name line it always had. Built in memory per request,
 * never stored.
 */

/**
 * The academy letterhead a certificate prints: the invoice's V.19 letterhead (tenancy
 * `brandingFor` through `letterheadOf`, logo bytes through `letterheadLogo`). Null = no
 * academy branding, so the page keeps its plain academy name line.
 */
export type CertificateLetterhead = NonNullable<InvoicePdfData["academy"]>;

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
// The kit's night (invoice `C.night`): the tile a logo made for dark backgrounds sits on.
const NIGHT = "#0C0D0B";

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

/**
 * Pure: the letterhead's colours on the certificate's light paper. The rule is the academy's
 * band colour (its primary, darkened until white text passes AA, so it always reads on paper);
 * an academy without a usable theme gets the template's frame accent. A logo sits on a tile of
 * the background it was made for, whatever the paper.
 */
export function letterheadColours(
  lh: Pick<CertificateLetterhead, "palette" | "logo">,
  accent: string,
): { rule: string; logoGround: string | null } {
  return {
    rule: lh.palette?.band ?? accent,
    logoGround: lh.logo ? (lh.logo.on === "dark" ? NIGHT : PAPER) : null,
  };
}

/** The head of the page: the academy letterhead, or the plain academy name line without one. */
function CertificateHead({
  c,
  accent,
  letterhead,
}: {
  c: CertificateViewWire;
  accent: string;
  letterhead: CertificateLetterhead | null;
}) {
  if (!letterhead)
    return (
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
    );
  const colours = letterheadColours(letterhead, accent);
  const logo = letterhead.logo;
  return (
    <View style={{ alignItems: "center" }}>
      {logo && colours.logoGround ? (
        <View
          style={{
            backgroundColor: colours.logoGround,
            borderRadius: 4,
            padding: 4,
            marginBottom: 8,
          }}
        >
          <Image
            src={{ data: logo.data, format: logo.format }}
            style={{ height: 36, maxWidth: 160, objectFit: "contain" }}
          />
        </View>
      ) : null}
      <Text
        style={{
          fontFamily: BODY,
          fontSize: 14,
          fontWeight: 700,
          letterSpacing: 1,
          color: INK,
          textAlign: "center",
        }}
      >
        {letterhead.name}
      </Text>
      <View style={{ width: 96, height: 3, backgroundColor: colours.rule, marginTop: 8 }} />
    </View>
  );
}

function CertificatePage({
  c,
  letterhead,
}: {
  c: CertificateViewWire;
  letterhead: CertificateLetterhead | null;
}) {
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
        <CertificateHead c={c} accent={accent} letterhead={letterhead} />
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

/**
 * Every certificate in `certs`, one page each, as PDF bytes; with the academy `letterhead` at
 * the head of each page when the academy has one (spec 057 V.19), else the plain name line.
 */
export async function renderCertificatesPdf(
  certs: readonly CertificateViewWire[],
  letterhead: CertificateLetterhead | null = null,
): Promise<Uint8Array> {
  registerFonts(certificateFonts());
  return renderPdf(
    <Document title="Certificates">
      {certs.map((c) => (
        <CertificatePage key={c.awardId} c={c} letterhead={letterhead} />
      ))}
    </Document>,
  );
}
