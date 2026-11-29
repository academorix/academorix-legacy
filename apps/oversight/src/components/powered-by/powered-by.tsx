import { useT } from "@/components/i18n/i18n";

/**
 * "Powered by Academorix Oversight": one small muted line at the foot of the rail and of the
 * sign-in panel, always in Academorix colours, never in the band or beside the authority's name
 * (design canvas, board CcBrandSystem).
 */
export function PoweredBy({ className = "" }: { className?: string }) {
  const t = useT();
  return (
    <p className={`flex items-center gap-1.5 text-xs text-muted ${className}`}>
      <svg aria-hidden className="h-3 w-auto shrink-0" fill="var(--brand-mark)" viewBox="0 0 64 64">
        <path d="M4 56 L26 8 H38 L16 56 Z" />
        <path d="M26 8 H38 L50 56 H38 Z" />
        <path d="M0 42 L3.21 35 H40 V42 Z" />
        <path d="M44 18 L46.75 12 H62 L59.25 18 Z" />
      </svg>
      {t("oversight.poweredBy")}
    </p>
  );
}
