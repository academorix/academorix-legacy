import { Text, type TextProps } from "react-native";

import { useScript } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { arabicTextStyle } from "@/lib/typography";

type Props = TextProps & { className?: string };

const TABULAR = { fontVariant: ["tabular-nums" as const] };

/** h2/h3: Barlow 600, upright — card and section headings. */
export function Heading({ className = "", ...props }: Props) {
  return (
    <Text
      accessibilityRole="header"
      className={`font-heading-semibold text-foreground ${className}`}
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
      {...props}
    />
  );
}

export function Body({ className = "", ...props }: Props) {
  return <Text className={`font-body text-foreground ${className}`} {...props} />;
}

/** The 12px label — the only uppercase UI text (table heads, chip labels, eyebrows). Arabic has no case and
 * tracking breaks its joins, so it is plain there. */
export function Eyebrow({ className = "", style, ...props }: Props) {
  const script = useScript();
  return (
    <Text
      className={`font-body-semibold text-xs uppercase tracking-wider text-muted ${className}`}
      style={[arabicTextStyle(script), style]}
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
      {...props}
    />
  );
}

/** Display numerals: Barlow Condensed 900 italic, tabular — energy 3 (family, athlete) only. */
export function DisplayNum({ className = "", style, ...props }: Props) {
  return (
    <Text
      className={`font-display text-foreground ${className}`}
      style={[TABULAR, { includeFontPadding: false }, style]}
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
