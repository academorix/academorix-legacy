import { Globe } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AE, BH, KW, OM, QA, RU, SA, US } from "country-flag-icons/react/3x2";
import type { ReactNode } from "react";

const COUNTRY = { AE, BH, KW, OM, QA, RU, SA, US } as const;

export type FlagCode = keyof typeof COUNTRY | "arabic" | "globe";

/**
 * The Arabic-language flag: green field, white ض ("the language of the ḍād"). A language flag,
 * not a country's — Arabic serves many countries. The glyph is Tajawal Bold's isolated ض
 * (SIL Open Font License) as a path, so it renders the same without the font loaded.
 */
function ArabicFlag() {
  return (
    <svg aria-hidden className="size-full" viewBox="0 0 30 20">
      <rect fill="#00732f" height="20" width="30" />
      <path
        d="M19.74 6Q19.34 6 19.11 5.76Q18.87 5.52 18.87 5.11Q18.87 4.73 19.11 4.49Q19.34 4.25 19.74 4.25Q20.14 4.25 20.37 4.48Q20.6 4.71 20.6 5.11Q20.6 6 19.74 6ZM14.78 11.61Q15.4 9.69 16.64 8.47Q17.99 7.12 19.74 7.12Q21.31 7.12 22.25 8.2Q23.04 9.12 23.04 10.47V10.76Q23.04 11.97 22.29 12.65Q21.64 13.23 20.6 13.23H14.87Q14.42 13.23 14.04 13.11Q13.79 14.38 12.75 15.11Q11.82 15.75 10.5 15.75Q8.71 15.75 7.72 14.49Q6.96 13.51 6.96 12.18Q6.96 11.13 7.45 10.35L9.04 10.02Q8.51 10.92 8.51 11.92Q8.51 12.92 9.080 13.55Q9.62 14.15 10.5 14.15Q11.41 14.15 11.92 13.68Q12.43 13.22 12.43 12.38V8.92L14.1 8.04V10.67Q14.1 11.52 14.78 11.61ZM21.37 10.66V10.47Q21.37 9.68 20.92 9.17Q20.47 8.67 19.76 8.67Q18.72 8.67 17.83 9.46Q16.93 10.26 16.41 11.62H20.54Q21.02 11.62 21.19 11.42Q21.37 11.21 21.37 10.66Z"
        fill="#fff"
      />
    </svg>
  );
}

/**
 * A 3:2 flag with rounded corners and a 1px inner hairline, so white fields (and the dark
 * theme's dark ones) keep their edge. Decorative: the row or trigger names the option.
 * `globe` stands for a language spoken across many countries (English).
 */
export function Flag({ code, className }: { code: FlagCode; className?: string }) {
  if (code === "globe") {
    return (
      <span
        aria-hidden
        className={cn("flex h-4 w-6 shrink-0 items-center justify-center text-muted", className)}
      >
        <Globe className="size-4" />
      </span>
    );
  }
  let art: ReactNode;
  if (code === "arabic") art = <ArabicFlag />;
  else {
    const Country = COUNTRY[code];
    art = <Country aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />;
  }
  return (
    <span
      aria-hidden
      className={cn(
        "relative block h-4 w-6 shrink-0 overflow-hidden rounded-[3px]",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_rgb(0_0_0/0.14)] dark:after:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18)]",
        className,
      )}
    >
      {art}
    </span>
  );
}
