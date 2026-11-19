import {
  CircleCheck,
  CircleExclamation,
  Ellipsis,
  Globe,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  Dropdown,
  FieldError,
  Input,
  Label,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer";
import { useI18n } from "@/lib/i18n";
import { isWordLocale, WORD_LOCALES, type WordLocale } from "@/lib/words-text";
import { dirOfLocale, languageInfo, nativeName } from "@/lib/words-languages";
import { dubaiToday, readProblem, READER_NAME_MAX } from "@/lib/words-read";
import { isBeta, MAX_NEXT_TO_ENGLISH, toggleShown, type WordLanguage } from "@/lib/words-view";
import { ActionError } from "@/ui";

import { AddPill, Tag } from "./controls";

/*
 * The language controls of Ops → Website → Words: the picker that puts up to two languages beside
 * English (chosen from all fifteen, each in its own script, Beta marked), the Languages panel with
 * the native readers' records (who read a language and when; a language is Beta until one has),
 * and the two small dialogs that record or take back a read. The phrases a language lacks come from
 * the server; whether a language is Beta is the domain's flag unless Ops holds a read for it.
 */

/** A language's name in the Ops language ("Hindi"), from the catalogue. */
export function useLanguageName(): (l: WordLocale) => string {
  const { t } = useI18n();
  return (l) => t(`ops.words.lang.${l}`);
}

/** The name of a language and, after it, the name in its own script when that differs. */
export function LanguageName({ locale, muted = true }: { locale: WordLocale; muted?: boolean }) {
  const name = useLanguageName()(locale);
  const own = nativeName(locale);
  return (
    <>
      {name}
      {own !== name ? (
        <>
          {" "}
          <bdi
            className={muted ? "font-normal text-muted" : "font-normal"}
            dir={dirOfLocale(locale)}
            lang={locale}
          >
            {own}
          </bdi>
        </>
      ) : null}
    </>
  );
}

/** "Beta" as a tag: warning tone with an icon, never colour alone. */
export function BetaTag() {
  const { t } = useI18n();
  return (
    <Tag tone="warning">
      <TriangleExclamation aria-hidden />
      {t("common.languageBeta")}
    </Tag>
  );
}

/**
 * "Shown side by side": English (the source, always there), the chosen languages with a remove
 * button each, and "Add language" with all fifteen to choose from. Two at most beside English; at
 * the limit the other items are off and the reason is said beside the button.
 */
export function LanguagePicker({
  shown,
  languages,
  beta,
  onChange,
}: {
  shown: readonly WordLocale[];
  languages: readonly WordLanguage[];
  beta: Readonly<Record<WordLocale, boolean>>;
  onChange: (next: WordLocale[]) => void;
}) {
  const { t, format } = useI18n();
  const name = useLanguageName();
  const full = shown.length >= MAX_NEXT_TO_ENGLISH;
  const missing = new Map(languages.map((l) => [l.locale, l.missing]));
  const others = WORD_LOCALES.filter((l) => l !== "en");
  return (
    <div
      aria-label={t("ops.words.pickerLabel")}
      className="flex flex-wrap items-center gap-2"
      role="group"
    >
      <span className="type-caption text-muted">{t("ops.words.shownLabel")}</span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-field-border bg-field px-2.5 type-caption font-semibold">
        {name("en")}
        <span className="font-normal text-muted">{t("ops.words.sourceTag")}</span>
      </span>
      {shown.map((l) => (
        <span
          key={l}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border border-mark bg-accent-soft ps-2.5 pe-1 type-caption font-semibold text-accent-soft-foreground"
        >
          <span>
            <LanguageName locale={l} />
          </span>
          {beta[l] ? <BetaTag /> : null}
          <Button
            isIconOnly
            aria-label={t("ops.words.removeLanguage", { language: name(l) })}
            className="size-5 min-h-0 min-w-0 rounded-full"
            size="sm"
            variant="ghost"
            onPress={() => onChange(toggleShown(shown, l))}
          >
            <Xmark aria-hidden className="size-3" />
          </Button>
        </span>
      ))}
      <Dropdown>
        <AddPill label={t("ops.words.addLanguage")} />
        <Dropdown.Popover placement="bottom start">
          <Dropdown.Menu
            aria-label={t("ops.words.pickerLabel")}
            disabledKeys={full ? others.filter((l) => !shown.includes(l)) : []}
            selectedKeys={new Set<string>(shown)}
            selectionMode="multiple"
            onSelectionChange={(keys) => {
              if (keys === "all") return;
              const chosen = new Set(keys as Set<string>);
              // Keep the order they are shown in; a new one goes last.
              const kept = shown.filter((l) => chosen.has(l));
              const added = others.filter((l) => chosen.has(l) && !shown.includes(l));
              onChange([...kept, ...added].slice(0, MAX_NEXT_TO_ENGLISH));
            }}
          >
            {others.map((l) => (
              <Dropdown.Item key={l} id={l} textValue={`${name(l)} ${nativeName(l)}`}>
                <Dropdown.ItemIndicator />
                <Label className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
                  <LanguageName locale={l} />
                </Label>
                {beta[l] ? <BetaTag /> : null}
                {(missing.get(l) ?? 0) > 0 ? (
                  <span className="type-caption tabular-nums text-muted">
                    {format.number(missing.get(l) ?? 0)}
                  </span>
                ) : null}
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {full ? <span className="type-caption text-muted">{t("ops.words.pickerFull")}</span> : null}
    </div>
  );
}

/**
 * The Languages panel: all fifteen with their state (live, read by a named reader on a day, or Beta
 * and not yet read), what each still lacks, and the record actions. Recording a read is an Ops
 * action: it carries the reader's name and the day, is audited with the operator's name, and takes
 * the language out of Beta everywhere the catalogue says so.
 */
export function LanguagesDrawer({
  isOpen,
  languages,
  betaByDefault,
  onClose,
  onShow,
  onShowMissing,
  onMarkRead,
  onClearRead,
}: {
  isOpen: boolean;
  languages: readonly WordLanguage[];
  /** The domain's flag per language (false for the ones that ship). */
  betaByDefault: Readonly<Record<WordLocale, boolean>>;
  onClose: () => void;
  /** Put this language beside English in the editor and close the panel. */
  onShow: (locale: WordLocale) => void;
  /** List the phrases this language still lacks and close the panel. */
  onShowMissing: (locale: WordLocale) => void;
  /** Absent while the server cannot record a read: the panel then shows the records and no button. */
  onMarkRead?: (locale: WordLocale, reader: string, readOn: string) => Promise<void>;
  onClearRead?: (locale: WordLocale) => Promise<void>;
}) {
  const { t, format } = useI18n();
  const name = useLanguageName();
  const [marking, setMarking] = useState<WordLocale | null>(null);
  const [clearing, setClearing] = useState<WordLocale | null>(null);
  const betaCount = languages.filter((l) => isBeta(betaByDefault[l.locale], l.read)).length;
  return (
    <DetailDrawer
      wide
      eyebrow={t("ops.words.title")}
      isOpen={isOpen}
      title={t("ops.words.languagesTitle")}
      onClose={onClose}
    >
      <p className="type-small text-muted">
        {t("ops.words.languagesBody", { count: format.number(betaCount) })}
      </p>
      <div className="overflow-hidden rounded-surface border border-separator">
        <table className="w-full table-fixed border-collapse type-small">
          <caption className="sr-only">{t("ops.words.languagesTitle")}</caption>
          <thead>
            <tr className="border-b border-separator text-start type-caption font-semibold uppercase tracking-wider text-muted rtl:tracking-normal">
              <th className="px-3 py-2 text-start font-semibold" scope="col">
                {t("ops.words.col.language")}
              </th>
              <th className="w-[160px] px-3 py-2 text-start font-semibold" scope="col">
                {t("ops.words.col.state")}
              </th>
              <th className="w-[132px] px-3 py-2 text-start font-semibold" scope="col">
                {t("ops.words.col.lacks")}
              </th>
              <th className="w-12 px-2 py-2" scope="col">
                <span className="sr-only">{t("ops.words.col.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {languages.map((l) => {
              const info = languageInfo(l.locale);
              const beta = isBeta(betaByDefault[l.locale], l.read);
              const ships = !betaByDefault[l.locale];
              const canRecord = betaByDefault[l.locale] && onMarkRead && onClearRead;
              return (
                <tr key={l.locale} className="border-b border-separator align-top last:border-b-0">
                  <th className="px-3 py-2 text-start font-normal" scope="row">
                    <p className="font-semibold">
                      <LanguageName locale={l.locale} />
                    </p>
                    <p className="type-caption text-muted">
                      <bdi dir="ltr">{l.locale}</bdi>
                      {info.dir === "rtl" ? ` · ${t("ops.words.rtlTag")}` : ""}
                    </p>
                    {l.read ? (
                      <p className="mt-0.5 type-caption text-muted">
                        {t("ops.words.readBy", {
                          name: l.read.readerName,
                          date: format.date(`${l.read.readOn}T12:00:00Z`, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            timeZone: "UTC",
                          }),
                        })}{" "}
                        {t("ops.words.recordedBy", { name: l.read.recordedBy })}
                      </p>
                    ) : null}
                  </th>
                  <td className="px-3 py-2">
                    {beta ? (
                      <Chip color="warning" size="sm" variant="soft">
                        <TriangleExclamation aria-hidden className="size-3" />
                        <Chip.Label>{t("ops.words.langState.beta")}</Chip.Label>
                      </Chip>
                    ) : (
                      <Chip color="success" size="sm" variant="soft">
                        <CircleCheck aria-hidden className="size-3" />
                        <Chip.Label>
                          {ships && l.read === null
                            ? t("ops.words.langState.live")
                            : t("ops.words.langState.read")}
                        </Chip.Label>
                      </Chip>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <p className="flex items-center gap-1.5 type-caption">
                      {l.missing > 0 ? (
                        <>
                          <TriangleExclamation
                            aria-hidden
                            className="size-3 shrink-0 text-warning"
                          />
                          {t("ops.words.langMissing", { count: format.number(l.missing) })}
                        </>
                      ) : (
                        <>
                          <CircleCheck aria-hidden className="size-3 shrink-0 text-success" />
                          {t("ops.words.langComplete")}
                        </>
                      )}
                    </p>
                  </td>
                  <td className="px-2 py-1.5 text-end">
                    <Dropdown>
                      <Button
                        isIconOnly
                        aria-label={t("ops.words.languageActions", { language: name(l.locale) })}
                        className="size-7 min-h-0 min-w-0"
                        size="sm"
                        variant="ghost"
                      >
                        <Ellipsis aria-hidden className="size-4" />
                      </Button>
                      <Dropdown.Popover placement="bottom end">
                        <Dropdown.Menu
                          aria-label={t("ops.words.languageActions", { language: name(l.locale) })}
                        >
                          <Dropdown.Item
                            id="show"
                            textValue={t("ops.words.showInEditor")}
                            onAction={() => {
                              onShow(l.locale);
                              onClose();
                            }}
                          >
                            <Label>{t("ops.words.showInEditor")}</Label>
                          </Dropdown.Item>
                          <Dropdown.Item
                            id="missing"
                            isDisabled={l.missing === 0}
                            textValue={t("ops.words.showMissingIn")}
                            onAction={() => {
                              onShowMissing(l.locale);
                              onClose();
                            }}
                          >
                            <Label>{t("ops.words.showMissingIn")}</Label>
                          </Dropdown.Item>
                          {canRecord ? (
                            l.read ? (
                              <Dropdown.Item
                                id="clear"
                                textValue={t("ops.words.clearRead")}
                                onAction={() => setClearing(l.locale)}
                              >
                                <Label>{t("ops.words.clearRead")}</Label>
                              </Dropdown.Item>
                            ) : (
                              <Dropdown.Item
                                id="mark"
                                textValue={t("ops.words.markRead")}
                                onAction={() => setMarking(l.locale)}
                              >
                                <Label>{t("ops.words.markRead")}</Label>
                              </Dropdown.Item>
                            )
                          ) : null}
                        </Dropdown.Menu>
                      </Dropdown.Popover>
                    </Dropdown>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="type-caption text-muted">{t("ops.words.languagesRule")}</p>
      {onMarkRead ? (
        <MarkReadDialog locale={marking} onClose={() => setMarking(null)} onConfirm={onMarkRead} />
      ) : null}
      {onClearRead ? (
        <ClearReadDialog
          locale={clearing}
          onClose={() => setClearing(null)}
          onConfirm={onClearRead}
        />
      ) : null}
    </DetailDrawer>
  );
}

/** "Mark Hindi as read?": the native reader's name and the day they finished, recorded with the operator. */
function MarkReadDialog({
  locale,
  onClose,
  onConfirm,
}: {
  locale: WordLocale | null;
  onClose: () => void;
  onConfirm: (locale: WordLocale, reader: string, readOn: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const name = useLanguageName();
  const today = dubaiToday();
  const [reader, setReader] = useState("");
  const [day, setDay] = useState(today);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const problem = readProblem(reader, day, today);
  const shown = tried ? problem : null;
  const close = () => {
    setReader("");
    setDay(today);
    setTried(false);
    setFailure(null);
    onClose();
  };
  return (
    <AlertDialog.Backdrop isOpen={locale !== null} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="rounded-surface sm:max-w-[480px]">
          <AlertDialog.Header>
            <AlertDialog.Heading className="type-small font-semibold">
              {locale ? t("ops.words.markReadTitle", { language: name(locale) }) : ""}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="type-small text-muted">{t("ops.words.markReadBody")}</p>
            <TextField
              isInvalid={shown === "reader_missing" || shown === "reader_long"}
              name="reader"
              value={reader}
              onChange={setReader}
            >
              <Label>{t("ops.words.readerLabel")}</Label>
              <Input maxLength={READER_NAME_MAX + 20} />
              <Description>{t("ops.words.readerHint")}</Description>
              <FieldError>
                {shown === "reader_long"
                  ? t("ops.words.readerLong", { max: READER_NAME_MAX })
                  : t("ops.words.readerMissing")}
              </FieldError>
            </TextField>
            <TextField
              isInvalid={shown === "day_invalid" || shown === "day_future"}
              name="read-on"
              value={day}
              onChange={setDay}
            >
              <Label>{t("ops.words.dayLabel")}</Label>
              <Input max={today} type="date" />
              <FieldError>
                {shown === "day_future" ? t("ops.words.dayFuture") : t("ops.words.dayInvalid")}
              </FieldError>
            </TextField>
            <p className="type-caption text-muted">{t("ops.words.markReadRecorded")}</p>
            <ActionError error={failure} />
          </AlertDialog.Body>
          <AlertDialog.Footer className="justify-between">
            <Button slot="close" variant="ghost">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isPending={pending}
              variant="primary"
              onPress={() => {
                setTried(true);
                if (problem || !locale) return;
                setPending(true);
                setFailure(null);
                onConfirm(locale, reader.trim(), day)
                  .then(close)
                  .catch((e: unknown) => setFailure(e))
                  .finally(() => setPending(false));
              }}
            >
              <Globe aria-hidden className="size-4" />
              {t("ops.words.markRead")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/** "Take back the read of Hindi?": the language is Beta again; the earlier record stays in the audit log. */
function ClearReadDialog({
  locale,
  onClose,
  onConfirm,
}: {
  locale: WordLocale | null;
  onClose: () => void;
  onConfirm: (locale: WordLocale) => Promise<void>;
}) {
  const { t } = useI18n();
  const name = useLanguageName();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const close = () => {
    setFailure(null);
    onClose();
  };
  return (
    <AlertDialog.Backdrop isOpen={locale !== null} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="rounded-surface sm:max-w-[480px]">
          <AlertDialog.Header>
            <AlertDialog.Heading className="type-small font-semibold">
              {locale ? t("ops.words.clearReadTitle", { language: name(locale) }) : ""}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="flex items-start gap-3 type-small text-muted">
              <CircleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("ops.words.clearReadBody")}
            </p>
            <ActionError error={failure} />
          </AlertDialog.Body>
          <AlertDialog.Footer className="justify-between">
            <Button slot="close" variant="ghost">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isPending={pending}
              variant="danger-soft"
              onPress={() => {
                if (!locale) return;
                setPending(true);
                setFailure(null);
                onConfirm(locale)
                  .then(close)
                  .catch((e: unknown) => setFailure(e))
                  .finally(() => setPending(false));
              }}
            >
              {t("ops.words.clearReadConfirm")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/**
 * "Missing in: Hindi": narrows the missing-words filter to one language. A dashed pill that opens a
 * menu of the fifteen, each with how many phrases it still lacks; "Any language" is the default.
 */
export function MissingInMenu({
  value,
  languages,
  onChange,
}: {
  value: WordLocale | null;
  languages: readonly WordLanguage[];
  onChange: (next: WordLocale | null) => void;
}) {
  const { t, format } = useI18n();
  const name = useLanguageName();
  const missing = new Map(languages.map((l) => [l.locale, l.missing]));
  return (
    <Dropdown>
      <AddPill chosen={value ? name(value) : undefined} label={t("ops.words.missingIn")} />
      <Dropdown.Popover placement="bottom start">
        <Dropdown.Menu
          aria-label={t("ops.words.missingIn")}
          selectedKeys={new Set<string>(value ? [value] : [])}
          selectionMode="single"
          onSelectionChange={(keys) => {
            if (keys === "all") return;
            const next = [...(keys as Set<string>)][0];
            onChange(isWordLocale(next) ? next : null);
          }}
        >
          {[null, ...WORD_LOCALES].map((l) => (
            <Dropdown.Item
              key={l ?? "any"}
              id={l ?? ""}
              textValue={l ? `${name(l)} ${nativeName(l)}` : t("ops.words.anyLanguage")}
              onAction={l === null ? () => onChange(null) : undefined}
            >
              <Dropdown.ItemIndicator />
              <Label className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
                {l ? <LanguageName locale={l} /> : t("ops.words.anyLanguage")}
              </Label>
              {l ? (
                <span className="type-caption tabular-nums text-muted">
                  {format.number(missing.get(l) ?? 0)}
                </span>
              ) : null}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
