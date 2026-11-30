import { tierFrame } from "@academorix/brand/card-frames";
import { SPORT_PATTERN_VIEWBOX, SPORT_PATTERNS } from "@academorix/brand/sport-patterns";
import type { PlayerCardView } from "@academorix/domain";

/*
 * CardImage: the card as a picture to share. It draws the SAFE card only: the caller passes
 * `shareableCard(card, athlete, decision)` (a minor is named by first name, no group), with
 * `hideCardNumbers` already applied when the academy hides numbers, so this file never decides what
 * may leave: it draws what it is given. No photo and no portrait are ever drawn (the public share
 * page shows the branded card, never the athlete's picture).
 *
 * The picture is made in two layers on one canvas, the way the Coach Studio exports a board (copied
 * here, not imported from the studio). The shapes are an SVG drawn as an image, which cannot load web
 * fonts or read CSS variables, so it uses the frame's literal colours and carries no text. The words
 * are then drawn on the canvas, after `document.fonts.load()`, in the brand's faces (the page's
 * `--font-display` / `--font-sans`, and Changa / Tajawal for an Arabic string, upright, no tracking).
 * Text is centred, so Arabic and Latin names both sit right.
 */

const W = 1080;
const H = 1350;

/** One line of words on the picture, in the card's 1080 x 1350 space. */
export interface ShareText {
  text: string;
  x: number;
  y: number;
  size: number;
  weight: number;
  /** Display is the headline face (Barlow Condensed, Changa); body is the UI face (Barlow, Tajawal). */
  face: "display" | "body";
  italic?: boolean;
  /** Tracking in px for Latin text; never applied to Arabic. */
  spacing?: number;
  /** 0..1, default 1. */
  alpha?: number;
  fill: string;
}

/** The shapes (an SVG without text) and the words to draw over it. */
export interface ShareImage {
  svg: string;
  texts: readonly ShareText[];
}

export interface ShareImageWords {
  /** "Gold", "Elite", or null for an untiered card. */
  tier: string | null;
  /** "Rated against U10", or null. */
  ratedAgainst: string | null;
  /** The special card line, or null. */
  special: string | null;
  /** "Made with Academorix". */
  madeWith: string;
}

/** The figures on the face, as the view model already has them (empty when numbers are hidden). */
function figures(card: PlayerCardView): { abbr: string; display: string }[] {
  switch (card.layout) {
    case "rating":
    case "ladder":
      return card.stats.map((s) => ({ abbr: s.abbr, display: s.display }));
    case "statLine":
      return card.skills.map((s) => ({ abbr: s.abbr, display: s.display }));
    case "belt":
      return card.techniques.map((s) => ({ abbr: s.abbr, display: s.display }));
    case "lane":
    case "pbBoard":
      return card.events.map((s) => ({ abbr: s.abbr, display: s.display }));
    case "level":
      return card.apparatus.map((s) => ({ abbr: s.abbr, display: s.display }));
  }
}

const headline = (card: PlayerCardView): string | null => {
  // A belt is a colour word, not a number: it stays when numbers are hidden.
  if (card.layout === "belt") return card.progress.belt;
  if (card.numbersHidden) return null;
  switch (card.layout) {
    case "rating":
    case "ladder":
    case "statLine":
      return card.overall === null ? null : String(card.overall);
    case "level":
      return card.level === null ? null : String(card.level);
    case "lane":
      return card.headline?.display ?? null;
    case "pbBoard":
      return card.best?.display ?? null;
  }
};

/** The card as shapes plus words, `W` x `H`, in the tier's literal light colours. */
export function shareImage(card: PlayerCardView, words: ShareImageWords): ShareImage {
  const f = tierFrame(card.tier);
  const c = f.light;
  const { width: pw, height: ph } = SPORT_PATTERN_VIEWBOX;
  const pattern = SPORT_PATTERNS[card.pattern]
    .map(
      (l) =>
        `<path d="${l.d}" fill="none" stroke="${c.pattern}" stroke-width="2"${l.dash ? ` stroke-dasharray="${l.dash}"` : ""}${l.opacity !== undefined ? ` stroke-opacity="${l.opacity}"` : ""}/>`,
    )
    .join("");
  const notches = Array.from({ length: f.notches }, (_, i) => {
    const x = W / 2 - (f.notches * 44) / 2 + i * 44;
    return `<polygon fill="${c.edge}" points="${x + 10},120 ${x + 34},120 ${x + 24},170 ${x},170"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${c.ground}"/>
<svg x="0" y="0" width="${W}" height="${H}" viewBox="0 0 ${pw} ${ph}" preserveAspectRatio="xMidYMid slice">${pattern}</svg>
<rect x="${f.edgeWidth * 4}" y="${f.edgeWidth * 4}" width="${W - f.edgeWidth * 8}" height="${H - f.edgeWidth * 8}" rx="40" fill="none" stroke="${c.edge}" stroke-width="${f.edgeWidth * 4}"/>
${notches}
</svg>`;

  const texts: ShareText[] = [];
  const add = (t: Omit<ShareText, "x" | "fill"> & { x?: number }) =>
    texts.push({ x: W / 2, fill: c.ink, ...t });
  add({
    text: `${card.sportName.toUpperCase()}${card.season ? ` · ${card.season}` : ""}`,
    y: 100,
    size: 34,
    weight: 700,
    face: "body",
    spacing: 4,
    alpha: 0.75,
  });
  if (words.tier)
    add({
      text: words.tier.toUpperCase(),
      y: 260,
      size: 48,
      weight: 800,
      face: "display",
      spacing: 6,
    });
  const big = headline(card);
  if (big) add({ text: big, y: 560, size: 300, weight: 900, face: "display", italic: true });
  figures(card)
    .slice(0, 6)
    .forEach((r, i) => {
      const x = 240 + (i % 3) * 300;
      const y = 800 + Math.floor(i / 3) * 120;
      add({ text: r.display, x, y, size: 64, weight: 800, face: "display" });
      add({ text: r.abbr, x, y: y + 40, size: 28, weight: 500, face: "body", alpha: 0.7 });
    });
  if (words.special) add({ text: words.special, y: 1090, size: 36, weight: 700, face: "body" });
  if (words.ratedAgainst)
    add({ text: words.ratedAgainst, y: 1140, size: 30, weight: 500, face: "body", alpha: 0.7 });
  add({ text: card.athleteName.toUpperCase(), y: 1220, size: 72, weight: 800, face: "display" });
  add({ text: words.madeWith, y: 1290, size: 28, weight: 500, face: "body", alpha: 0.6 });
  return { svg, texts };
}

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** The brand's font stack for a face: the page's tokens, the Arabic faces for an Arabic string. */
function family(face: ShareText["face"], arabic: boolean): string {
  const token = arabic
    ? face === "display"
      ? "--font-arabic-display"
      : "--font-arabic"
    : face === "display"
      ? "--font-display"
      : "--font-sans";
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || "sans-serif";
}

/** Rasterises the shapes and the words to a PNG data URL, `width` px wide (the aspect is the card's). */
export async function rasteriseCard(image: ShareImage, width = W): Promise<string> {
  const url = URL.createObjectURL(new Blob([image.svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const picture = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.addEventListener("load", () => resolve(img));
      img.addEventListener("error", () => reject(new Error("The image could not be drawn")));
      img.src = url;
    });
    const scale = width / W;
    const lines = image.texts.map((t) => {
      const arabic = ARABIC.test(t.text);
      const italic = t.italic && !arabic;
      return {
        t,
        arabic,
        font: `${italic ? "italic " : ""}${t.weight} ${t.size * scale}px ${family(t.face, arabic)}`,
      };
    });
    // The brand faces load on demand: wait for the ones this picture needs (a miss falls back).
    await Promise.all(
      lines.map((l) => document.fonts.load(l.font, l.t.text).catch(() => [])),
    ).catch(() => undefined);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.round(width * (H / W));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas");
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    for (const { t, arabic, font } of lines) {
      ctx.font = font;
      ctx.direction = arabic ? "rtl" : "ltr";
      ctx.letterSpacing = arabic || !t.spacing ? "0px" : `${t.spacing * scale}px`;
      ctx.globalAlpha = t.alpha ?? 1;
      ctx.fillStyle = t.fill;
      ctx.fillText(t.text, t.x * scale, t.y * scale);
    }
    ctx.globalAlpha = 1;
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Saves a PNG data URL as a file. */
export function downloadCardPng(dataUrl: string, name = "player-card"): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `${name}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
