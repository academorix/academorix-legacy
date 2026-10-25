import { useAdminStructure, useTenantTheme } from "@academorix/api/react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { useI18n } from "@/lib/i18n";

/** Up to two letters (first of the first two words), so a lone "Q" never reads as a zero. */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();
}

/**
 * "Setting up <academy>" beside the Academorix wordmark: the only place the academy's brand
 * (name, logo for the current mode) shows outside the Branding step's preview. It reads the saved
 * theme, so it is right after a reload and after returning from Stripe.
 */
export function AcademyChip() {
  const { t } = useI18n();
  const name = useAdminStructure().data?.tenant.name;
  const logo = useTenantTheme().data?.theme?.logo;
  if (!name) return null;
  return (
    <span className="type-small inline-flex min-w-0 items-center gap-2 rounded-full border border-separator bg-surface px-3 py-1">
      <BrandLogo
        fallback={
          <span
            aria-hidden
            className="grid size-6 shrink-0 place-items-center rounded-md bg-accent-soft text-[10px] font-semibold leading-none"
          >
            {initials(name)}
          </span>
        }
        logo={{ light: logo?.light ?? null, dark: logo?.dark ?? null }}
        size={24}
      />
      <span className="truncate">{t("console.onb.academyChip", { name })}</span>
    </span>
  );
}
