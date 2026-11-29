import { useAdminStructure, useTenantTheme } from "@academorix/api/react";
import { initialOf } from "@academorix/ui/web";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { useI18n } from "@/components/i18n/i18n";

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
            className="grid size-5 place-items-center rounded-surface bg-accent-soft type-caption font-semibold"
          >
            {initialOf(name)}
          </span>
        }
        logo={{ light: logo?.light ?? null, dark: logo?.dark ?? null }}
        size={20}
      />
      <span className="truncate">{t("console.onb.academyChip", { name })}</span>
    </span>
  );
}
