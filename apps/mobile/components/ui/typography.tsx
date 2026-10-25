import { Text, type TextProps } from "react-native";

import { useScript } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { arabicTextStyle } from "@/lib/typography";

type Props = TextProps & { className?: string };

const TABULAR = { fontVariant: ["tabular-nums" as const] };

/**
 * Dynamic Type caps (spec 050, task 9.5): body text may grow to 2× at the largest
 * accessibility size; data numerals stop at 1.4× so tables, KPIs and registers keep their
 * columns. A caller can still pass its own `maxFontSizeMultiplier`.
 */
export const BODY_MAX_FONT_SCALE = 2;
export const DATA_MAX_FONT_SCALE = 1.4;

/** h2/h3: Barlow 600, upright — card and section headings. */
export function Heading({ className = "", ...props }: Props) {
  return (
    <Text
      accessibilityRole="header"
      className={`font-heading-semibold text-foreground ${className}`}
      maxFontSizeMultiplier={BODY_MAX_FONT_SCALE}
      {...props}
    />
  );
}

/**
 * Page title: Barlow Condensed 800 italic, uppercase, 28px at most — the only italic at
 * energy 1, and on coach surfaces also session/class titles.
 * Arabic: Changa 700 upright (the font variables swap), no tracking, and a taller line — the
 * Latin 30px line clips Arabic ascenders and dots.
 */
export function Title({ className = "", style, ...props }: Props) {
  const script = useScript();
  return (
    <Text
      accessibilityRole="header"
      className={`font-heading-bold text-[28px] uppercase leading-[30px] text-foreground ${className}`}
      style={[arabicTextStyle(script, 40), style]}
      maxFontSizeMultiplier={BODY_MAX_FONT_SCALE}
      {...props}
    />
  );
}

export function Body({ className = "", ...props }: Props) {
  return (
    <Text
      className={`font-body text-foreground ${className}`}
      maxFontSizeMultiplier={BODY_MAX_FONT_SCALE}
      {...props}
    />
  );
}

/** The 12px label — the only uppercase UI text (table heads, chip labels, eyebrows). Arabic has no case and
 * tracking breaks its joins, so it is plain there. */
export function Eyebrow({ className = "", style, ...props }: Props) {
  const script = useScript();
  return (
    <Text
      className={`font-body-semibold text-xs uppercase tracking-wider text-muted ${className}`}
      style={[arabicTextStyle(script), style]}
      maxFontSizeMultiplier={BODY_MAX_FONT_SCALE}
      {...props}
    />
  );
}

/** Data numerals: Barlow 600, upright, tabular — tables, KPIs, registers, invoices. */
export function DataNum({ className = "", style, ...props }: Props) {
  return (
    <Text
      className={`font-body-semibold text-foreground ${className}`}
      style={[TABULAR, style]}
      maxFontSizeMultiplier={DATA_MAX_FONT_SCALE}
      {...props}
    />
  );
}

/** Display numerals: Barlow Condensed 900 italic, tabular — energy 3 (family, athlete) only. */
export function DisplayNum({ className = "", style, ...props }: Props) {
  const script = useScript();
  const arabic = script === "arabic";
  // Arabic ascenders and dots need the line room the tight Latin leading takes away (clipped hero amounts).
  return (
    <Text
      className={`font-display text-foreground ${className} ${arabic ? "leading-normal" : ""}`}
      style={[TABULAR, { includeFontPadding: arabic }, arabicTextStyle(script), style]}
      maxFontSizeMultiplier={DATA_MAX_FONT_SCALE}
      {...props}
    />
  );
}

/** Surface energy, set by the persona shell: coach runs the day (2), family/athlete belong (3). */
export function useEnergy(): 2 | 3 {
  const { persona } = useSession();
  return persona === "coach" ? 2 : 3;
}

/**
 * A big figure in the right voice for the surface: display numerals on family/athlete,
 * data numerals on coach. Numbers never count up — they just render.
 */
export function BigNum(props: Props) {
  const energy = useEnergy();
  return energy === 3 ? <DisplayNum {...props} /> : <DataNum {...props} />;
}
