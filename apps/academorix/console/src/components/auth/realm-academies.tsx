import { initialOf } from "@academorix/ui/web";
import { AE, BH, EG, JO, KW, OM, QA, SA } from "country-flag-icons/react/3x2";
import { BrandLogo } from "@/components/appearance/brand-logo";
import { useI18n } from "@/components/i18n/i18n";
import type { RealmAcademy } from "@/functions/sign-in-realm";

/*
 * The academies on an organization's sign-in panel (board AuthRealmSignIn B, "One sign-in for
 * every academy"): one row each, its crest, its name and where it is based. Presentation only:
 * the list says which academies the company account opens; signing in still checks every
 * membership. The country is a flag from `country-flag-icons` (ui.md §4, never an emoji) beside the
 * country's name in the reader's language, so the flag is never the only signal.
 */

const FLAGS: Record<string, typeof AE> = { AE, BH, EG, JO, KW, OM, QA, SA };

/** A country's name in the reader's language ("United Arab Emirates", "الإمارات"), or its code. */
function regionNames(locale: string): (code: string) => string {
  try {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    return (code) => names.of(code) ?? code;
  } catch {
    return (code) => code;
  }
}

function CountryFlag({ code }: { code: string }) {
  const Art = FLAGS[code];
  if (!Art) return null;
  return (
    <span
      aria-hidden
      className="relative inline-block h-3 w-[18px] shrink-0 overflow-hidden rounded-control bg-surface-secondary after:pointer-events-none after:absolute after:inset-0 after:rounded-control after:shadow-[inset_0_0_0_1px_var(--color-separator)]"
    >
      <Art aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />
    </span>
  );
}

function AcademyCrest({ academy }: { academy: RealmAcademy }) {
  return (
    <BrandLogo
      fallback={
        <span
          aria-hidden
          className="grid size-6 shrink-0 place-items-center rounded-control bg-accent type-caption font-semibold text-accent-foreground"
        >
          {initialOf(academy.name)}
        </span>
      }
      logo={{ light: academy.logo, dark: academy.logo }}
      size={24}
    />
  );
}

export function RealmAcademies({
  organization,
  academies,
}: {
  organization: string;
  academies: readonly RealmAcademy[];
}) {
  const { t, locale } = useI18n();
  const countryName = regionNames(locale);
  if (academies.length === 0) return null;
  return (
    <ul
      aria-label={t("auth.realm.organization.academiesLabel", { name: organization })}
      className="max-w-[28rem] space-y-2"
      data-testid="realm-academies"
    >
      {academies.map((a) => (
        <li
          className="flex min-w-0 items-center gap-3 rounded-control bg-foreground/10 px-3 py-2.5 ring-1 ring-foreground/5"
          key={a.name}
        >
          <AcademyCrest academy={a} />
          <span className="min-w-0 flex-1 truncate type-small font-semibold">{a.name}</span>
          {a.country ? (
            <span className="flex shrink-0 items-center gap-1.5 type-caption text-muted">
              <CountryFlag code={a.country} />
              {countryName(a.country)}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
