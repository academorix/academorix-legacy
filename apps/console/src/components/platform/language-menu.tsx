import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { Globe } from "@gravity-ui/icons";
import { Button, Chip, Dropdown, Label } from "@heroui/react";

import { SHOW_QA_LOCALES, useI18n } from "@/lib/i18n";

/*
 * The language control (spec 051 D5): a header button, never inside the account menu.
 * Choosing a language sets `lang` + `dir` on <html> (I18nProvider syncDocument).
 */
export function LanguageMenu({ className }: { className?: string }) {
  const { t, locale, setLocale } = useI18n();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: SHOW_QA_LOCALES });
  const current = languages.find((l) => l.code === locale);
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={t("console.shell.languageOf", { language: current?.nativeLabel ?? locale })}
        className={className ?? "size-11 shrink-0 sm:size-9"}
        data-testid="language-menu"
        size="sm"
        variant="ghost"
      >
        <Globe aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={t("console.shell.language")}
          selectedKeys={new Set([locale])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            const next = keys === "all" ? null : [...keys][0];
            if (next && ACADEMORIX_LOCALES.isLocale(next)) setLocale(next as AcademorixLocale);
          }}
        >
          {languages.map((l) => (
            <Dropdown.Item key={l.code} id={l.code} textValue={`${l.nativeLabel} ${l.label}`}>
              <Dropdown.ItemIndicator />
              <Label lang={l.pseudo ? undefined : l.code}>{l.nativeLabel}</Label>
              {l.beta ? (
                <Chip size="sm" variant="soft">
                  {t("common.languageBeta")}
                </Chip>
              ) : null}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
