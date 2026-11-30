import { Globe } from "@gravity-ui/icons";
import { Chip, Dropdown, Header, Label, Separator, Tooltip } from "@heroui/react";

import { IconButton } from "@/components/kit-console/icon-button";
import { MenuButton } from "@/components/menu-button/menu-button";
import { usePhone } from "@/components/overlay/overlay";
import { useI18n, useOfferedLocales } from "@/components/i18n/i18n";
import {
  isQaLocale,
  LOCALE_INFO,
  nativeLabelOf,
  type PickerLocale,
} from "@/functions/locales.function";

/*
 * THE language picker (owner, 16 Nov: the same fifteen languages as the landing page and the
 * console). One shared set of rows for every place that offers a language: the sign-in and the
 * public pages' headers (`LanguageMenu`), the account menu at the foot of the rail and the demo
 * menu (`LanguageSection`, a section of the menu around it). Each language is written in its own
 * script, never with a flag. A language that is Beta (every one but English and Arabic) wears a
 * "Beta" chip with the line "Translated, being read by native speakers": a tooltip with a pointer,
 * a second line on a phone (no hover), and the same words for a screen reader. A person picks their
 * own language; the choice is kept per browser (`lib/i18n.tsx`). Which languages appear is the
 * authority's profile and the catalogues' coverage (`useOfferedLocales`).
 */

function BetaMark({ language }: { language: string }) {
  const { t } = useI18n();
  const phone = usePhone();
  const chip = (
    <Chip size="sm" variant="soft">
      <Chip.Label>{t("oversight.prefs.beta")}</Chip.Label>
    </Chip>
  );
  return (
    <>
      {phone ? (
        chip
      ) : (
        <Tooltip delay={300}>
          {chip}
          <Tooltip.Content placement="end">{t("oversight.prefs.betaNote")}</Tooltip.Content>
        </Tooltip>
      )}
      <span className="sr-only">
        {language}: {t("oversight.prefs.betaNote")}
      </span>
    </>
  );
}

function LanguageRow({ code }: { code: PickerLocale }) {
  const { t } = useI18n();
  const phone = usePhone();
  const native = nativeLabelOf(code);
  const beta = isQaLocale(code) ? false : LOCALE_INFO[code].beta;
  return (
    <Dropdown.Item id={code} textValue={beta ? `${native}, ${t("oversight.prefs.beta")}` : native}>
      <Dropdown.ItemIndicator />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-2">
          <Label lang={isQaLocale(code) ? "en" : code}>{native}</Label>
          {beta ? <BetaMark language={native} /> : null}
        </span>
        {beta && phone ? (
          <span className="text-xs text-muted">{t("oversight.prefs.betaNote")}</span>
        ) : null}
      </div>
    </Dropdown.Item>
  );
}

/** The language rows as a section of a menu: for the account menu and the demo menu. Nothing when one language is offered. */
export function LanguageSection({ separated = false }: { separated?: boolean }) {
  const { t, picked, setLocale } = useI18n();
  const offered = useOfferedLocales();
  if (offered.length < 2) return null;
  return (
    <>
      {separated ? <Separator /> : null}
      <Dropdown.Section
        selectedKeys={new Set([picked])}
        selectionMode="single"
        onSelectionChange={(keys) => {
          const next = keys === "all" ? null : [...keys][0];
          const found = offered.find((l) => l === next);
          if (found) setLocale(found);
        }}
      >
        <Header>{t("oversight.prefs.language")}</Header>
        {offered.map((l) => (
          <LanguageRow key={l} code={l} />
        ))}
      </Dropdown.Section>
    </>
  );
}

/** The header button of the pages that have no rail (sign-in, public pages, the portal): a globe that opens the rows. */
export function LanguageMenu() {
  const { t, picked, setLocale } = useI18n();
  const offered = useOfferedLocales();
  // An authority that works in one language has nothing to switch.
  if (offered.length < 2) return null;
  return (
    <MenuButton
      className="min-w-56"
      label={t("oversight.prefs.language")}
      selectedKeys={new Set([picked])}
      selectionMode="single"
      renderTrigger={(open) => (
        <IconButton label={t("oversight.prefs.language")} onPress={open}>
          <Globe aria-hidden className="size-4" />
        </IconButton>
      )}
      onSelectionChange={(keys) => {
        const next = keys === "all" ? null : [...keys][0];
        const found = offered.find((l) => l === next);
        if (found) setLocale(found);
      }}
    >
      {offered.map((l) => (
        <LanguageRow key={l} code={l} />
      ))}
    </MenuButton>
  );
}
