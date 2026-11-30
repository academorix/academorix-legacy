import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { ChevronDown, Globe } from "@gravity-ui/icons";
import {
  Button,
  Chip,
  Description,
  Dropdown,
  Label,
  ListBox,
  Modal,
  SearchField,
  type Key,
} from "@heroui/react";
import { useMemo, useState } from "react";

import { SHOW_QA_LOCALES, useI18n } from "@/components/i18n/i18n";

import { saveWithUndo, useUndoCopy } from "./settings-window/undoable-save";

import {
  filterLanguages,
  languageRows,
  LANGUAGE_MENU_MAX,
  type LanguageRow,
} from "./language-rows";

/*
 * The one language control (ui.md language rule; R1-23): a globe, the current language in its own
 * name, a small arrow. It sits in the shell header, on the sign-in frame and in Preferences.
 *
 * Up to seven languages it opens a menu; above seven a searchable dialog (native name, English
 * name or code), so it keeps working as the catalogue grows to fifteen. Each language is written
 * in its own script with the English name as secondary text. No flags: a flag is a country, and a
 * language (Arabic) is spoken in many. Choosing sets `lang` + `dir` on <html> (I18nProvider).
 */

const sameLang = (l: LanguageRow) => (l.pseudo ? undefined : l.id);

function Beta({ label }: { label: string }) {
  return (
    <Chip size="sm" variant="soft">
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

export function LanguageMenu({
  className,
  variant = "ghost",
  isDisabled,
  withUndo = false,
}: {
  className?: string;
  /** A You page: the change saves with a "Saved" toast and Undo (R1-06). */
  withUndo?: boolean;
  /** `secondary` gives the trigger a field look (Preferences); `ghost` suits a header or frame. */
  variant?: "ghost" | "secondary";
  isDisabled?: boolean;
}) {
  const { t, locale, setLocale } = useI18n();
  const languages = ACADEMORIX_LOCALES.list({ includeQa: SHOW_QA_LOCALES });
  const rows = useMemo(() => languageRows(languages), [languages]);
  const current = rows.find((r) => r.id === locale);
  const name = t("console.shell.languageOf", { language: current?.label ?? locale });
  const undoCopy = useUndoCopy();
  const choose = (key: Key | null) => {
    const next = key === null ? null : String(key);
    if (next && ACADEMORIX_LOCALES.isLocale(next)) {
      if (withUndo && next !== locale)
        saveWithUndo(
          (v) => setLocale(v),
          locale,
          next as AcademorixLocale,
          undoCopy(t("setting.appearance.locale")),
        );
      else setLocale(next as AcademorixLocale);
    }
  };
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const visible = useMemo(() => filterLanguages(rows, query), [rows, query]);
  const asDialog = rows.length > LANGUAGE_MENU_MAX;

  const face = (
    <>
      <Globe aria-hidden className="size-4 shrink-0" />
      <span className="truncate" lang={current?.pseudo ? undefined : locale}>
        {current?.label ?? locale}
      </span>
      <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted" />
    </>
  );
  const triggerClass = className ?? "min-h-11 gap-2 sm:min-h-9";

  if (!asDialog) {
    return (
      <Dropdown>
        <Button
          aria-label={name}
          className={triggerClass}
          data-testid="language-menu"
          isDisabled={isDisabled}
          size="sm"
          variant={variant}
        >
          {face}
        </Button>
        <Dropdown.Popover className="min-w-56" placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.shell.language")}
            selectedKeys={new Set([locale])}
            selectionMode="single"
            onAction={choose}
          >
            {rows.map((l) => (
              <Dropdown.Item key={l.id} id={l.id} textValue={`${l.label} ${l.description}`}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <Label className="truncate font-medium" lang={sameLang(l)}>
                    {l.label}
                  </Label>
                  <Description className="truncate">{l.description}</Description>
                </div>
                {l.beta ? <Beta label={t("common.languageBeta")} /> : null}
                <Dropdown.ItemIndicator />
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    );
  }

  return (
    <>
      <Button
        aria-haspopup="dialog"
        aria-label={name}
        className={triggerClass}
        data-testid="language-menu"
        isDisabled={isDisabled}
        size="sm"
        variant={variant}
        onPress={() => {
          setQuery("");
          setOpen(true);
        }}
      >
        {face}
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container size="sm">
          <Modal.Dialog aria-label={t("console.shell.language")} data-testid="language-dialog">
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>{t("console.shell.language")}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-3">
              <SearchField
                autoFocus
                aria-label={t("console.language.search")}
                value={query}
                variant="secondary"
                onChange={setQuery}
              >
                <SearchField.Group>
                  <SearchField.SearchIcon />
                  <SearchField.Input placeholder={t("console.language.search")} />
                  <SearchField.ClearButton />
                </SearchField.Group>
              </SearchField>
              <ListBox
                aria-label={t("console.shell.language")}
                className="max-h-80 overflow-y-auto"
                renderEmptyState={() => (
                  <p className="type-small px-3 py-2 text-muted" role="status">
                    {t("console.picker.noMatches")}
                  </p>
                )}
                selectedKeys={new Set([locale])}
                selectionMode="single"
                onSelectionChange={(keys) => {
                  const first = keys === "all" ? null : [...keys][0];
                  if (first === undefined) return;
                  choose(first);
                  setOpen(false);
                }}
              >
                {visible.map((l) => (
                  <ListBox.Item key={l.id} id={l.id} textValue={`${l.label} ${l.description}`}>
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex min-w-0 flex-col">
                        <span className="type-body truncate font-medium" lang={sameLang(l)}>
                          {l.label}
                        </span>
                        <span className="type-small truncate text-muted">{l.description}</span>
                      </span>
                      {l.beta ? <Beta label={t("common.languageBeta")} /> : null}
                    </span>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
