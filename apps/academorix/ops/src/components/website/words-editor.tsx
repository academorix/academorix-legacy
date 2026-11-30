import {
  CircleExclamation,
  CircleInfo,
  Ellipsis,
  Person,
  Pencil,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Chip, Dropdown, FieldError, Label, TextArea, TextField } from "@heroui/react";
import { useId } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { listJoin } from "@/functions/list-join.function";
import { blockingOf, checksOf, missingOf, neededIn } from "@/functions/words-check.function";
import { dirOfLocale, languageInfo, nativeName } from "@/functions/words-languages.function";
import { cutOff, lengthOf, pluralFormOf, type WordLocale } from "@/functions/words-text.function";
import {
  columnsOf,
  isChanged,
  isUnread,
  type PerLocale,
  type WordLanguage,
  type WordRow,
} from "@/functions/words-view.function";

import { ArrowMark } from "./arrow-link";
import { Card } from "./card";
import { Tag } from "./controls";
import { LanguagePicker, useLanguageName } from "./words-languages";
import type { SiteWordCheck } from "@academorix/domain";

/*
 * One phrase, in English and up to two other languages side by side (chosen from all fifteen,
 * English always the source): the draft words in a field each with its count against the language's
 * limit, the live words under it, and what the phrase is used in. States on the board: changed from
 * live, too long for a button (count in red, the button as it is cut off), a lost placeholder (the
 * field's error and "Send for approval is off"), a language not written yet. A language no native
 * reader has read yet is marked Beta, and every text in it says "Translated, not yet read". The
 * limits come with the phrase from the server (the language's factor already applied).
 */
export function WordsEditor({
  row,
  text,
  locked,
  missingTotal,
  shown,
  languages,
  beta,
  onShown,
  onChange,
  onBackToLive,
  onShowMissing,
  onSeeWhich,
  onShowLanguage,
}: {
  row: WordRow;
  /** The words as edited now (the draft, or what is being typed). */
  text: PerLocale<string>;
  /** A request is waiting for a decision: the draft cannot be edited. */
  locked: boolean;
  /** How many phrases lack a language (for the "show them" link). */
  missingTotal: number;
  /** The languages beside English. */
  shown: readonly WordLocale[];
  languages: readonly WordLanguage[];
  /** Whether each language is Beta (no native reader has read it). */
  beta: Readonly<Record<WordLocale, boolean>>;
  onShown: (next: WordLocale[]) => void;
  onChange: (locale: WordLocale, value: string) => void;
  onBackToLive: () => void;
  onShowMissing: () => void;
  /** Open the list of academies that reword this phrase. */
  onSeeWhich: () => void;
  /** Bring a language into the columns (the one a problem is in). */
  onShowLanguage: (locale: WordLocale) => void;
}) {
  const { t, format, locale: uiLocale } = useI18n();
  const name = useLanguageName();
  const limits = row.limits;
  const columns = columnsOf(shown);
  const blocking = blockingOf(checksOf(row.key, row.kind, text, limits));
  const problem = blocking[0] ?? null;
  const current: WordRow = { ...row, text };
  const missing = missingOf(row.key, text);
  const hidden = problem && !columns.includes(problem.locale) ? problem.locale : null;
  const header = (
    <>
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="type-small font-semibold" dir="auto">
            {text.en || row.key}
          </h2>
          {isChanged(current) ? (
            <Chip size="sm" variant="soft">
              <Pencil aria-hidden className="size-3" />
              <Chip.Label>{t("ops.words.draftChanged")}</Chip.Label>
            </Chip>
          ) : null}
          {missing.length > 0 ? (
            <Chip color="warning" size="sm" variant="soft">
              <TriangleExclamation aria-hidden className="size-3" />
              <Chip.Label>
                {missing.length === 1
                  ? t("ops.words.languageMissing", { language: name(missing[0]!) })
                  : t("ops.words.languagesMissing", { count: missing.length })}
              </Chip.Label>
            </Chip>
          ) : null}
        </div>
        <code className="block font-mono! type-caption text-muted" dir="ltr">
          {row.key}
        </code>
      </div>
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("ops.words.moreFor", { key: row.key })}
          className="size-7 min-h-0 min-w-0"
          size="sm"
          variant="ghost"
        >
          <Ellipsis aria-hidden className="size-4" />
        </Button>
        <Dropdown.Popover placement="bottom end">
          <Dropdown.Menu aria-label={t("ops.words.moreFor", { key: row.key })}>
            <Dropdown.Item
              id="back"
              isDisabled={locked || !isChanged(current)}
              textValue={t("ops.words.backToLive")}
              onAction={onBackToLive}
            >
              <Label>{t("ops.words.backToLive")}</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </>
  );
  const limitItems = columns.map((l) =>
    t("ops.words.limitItem", { limit: format.number(limits[l]), language: name(l) }),
  );
  const sameLimits = columns.every((l) => limits[l] === limits.en);
  return (
    <Card bodyClassName="space-y-3 p-4" header={header} label={t("ops.words.editorLabel")}>
      <div className="space-y-3 type-small">
        <div className="flex flex-wrap items-center gap-2">
          <span className="type-caption text-muted">{t("ops.words.usedIn")}</span>
          {row.usedIn.map((u) => (
            <Tag key={u}>{t.dynamic(`ops.words.place.${u}`, u)}</Tag>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="inline-flex items-center gap-1.5 font-bold">
            <Person aria-hidden className="size-3.5" />
            {t("ops.words.overridden", { count: row.overrides })}
          </span>
          {row.overrides > 0 ? (
            <Button className="group" size="sm" variant="ghost" onPress={onSeeWhich}>
              {t("ops.words.seeWhich")}
              <ArrowMark />
            </Button>
          ) : null}
        </div>
      </div>

      <LanguagePicker languages={languages} beta={beta} shown={shown} onChange={onShown} />

      <div
        className={`grid gap-3 ${columns.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}
        data-testid="words-columns"
      >
        {columns.map((l) => (
          <LocaleField
            key={l}
            beta={beta[l]}
            check={blocking.find((c) => c.locale === l) ?? null}
            group={row.group}
            isLocked={locked}
            limit={limits[l]}
            live={row.live[l]}
            locale={l}
            needed={neededIn(row.key, l)}
            phraseKey={row.key}
            value={text[l]}
            onChange={(v) => onChange(l, v)}
          />
        ))}
      </div>

      {problem?.problem === "too_long" && row.group === "button" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-control bg-surface-secondary p-3">
          <span
            className="rounded-control bg-surface-tertiary px-3 py-1.5 type-small font-semibold"
            dir={dirOfLocale(problem.locale)}
            lang={problem.locale}
          >
            {cutOff(text[problem.locale], problem.limit ?? limits[problem.locale])}
          </span>
          <span className="type-caption text-muted">{t("ops.words.cutOff")}</span>
        </div>
      ) : null}

      {problem ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-danger-soft p-3 type-small text-danger"
          role="alert"
        >
          <span className="flex items-center gap-3">
            <CircleExclamation aria-hidden className="size-4 shrink-0" />
            {hidden ? t("ops.words.sendOffIn", { language: name(hidden) }) : t("ops.words.sendOff")}
          </span>
          {hidden ? (
            <Button
              className="group"
              size="sm"
              variant="ghost"
              onPress={() => onShowLanguage(hidden)}
            >
              {t("ops.words.showLanguage", { language: name(hidden) })}
              <ArrowMark />
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex items-start gap-2 type-caption text-muted">
          <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <p>
            {sameLimits
              ? t("ops.words.limitSame", {
                  group: t(`ops.words.group.${row.group}.one`),
                  limit: format.number(limits.en),
                })
              : t("ops.words.limitEach", {
                  group: t(`ops.words.group.${row.group}.one`),
                  limits: listJoin(limitItems, uiLocale),
                })}{" "}
            {t("ops.words.placeholderNote", { example: "{academyName}" })}
          </p>
        </div>
      )}

      {missing.length > 0 && !problem ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-warning-soft p-3 type-small"
          role="status"
        >
          <span className="flex items-center gap-3">
            <TriangleExclamation aria-hidden className="size-4 shrink-0 text-warning" />
            {t("ops.words.canStillSend", { count: missingTotal })}
          </span>
          <Button className="group" size="sm" variant="ghost" onPress={onShowMissing}>
            {t("ops.words.showMissing", { count: missingTotal })}
            <ArrowMark />
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/** Taller lines for the scripts that need them (Devanagari, Bengali, Malayalam, Arabic, Han). */
const TALL = new Set(["arabic", "devanagari", "bengali", "malayalam", "han"]);

function LocaleField({
  locale,
  phraseKey,
  value,
  live,
  limit,
  check,
  needed,
  beta,
  isLocked,
  group,
  onChange,
}: {
  locale: WordLocale;
  phraseKey: string;
  value: string;
  live: string;
  limit: number;
  /** The problem that blocks a send in this language, if any. */
  check: SiteWordCheck | null;
  /** Whether this language needs this phrase (a plural form it lacks is not needed). */
  needed: boolean;
  /** No native reader has read this language yet. */
  beta: boolean;
  isLocked: boolean;
  group: WordRow["group"];
  onChange: (value: string) => void;
}) {
  const { t, format } = useI18n();
  const name = useLanguageName();
  const id = useId();
  const length = lengthOf(value);
  const over = length > limit;
  const info = languageInfo(locale);
  const dir = dirOfLocale(locale);
  const changed = value !== live;
  const empty = value.trim() === "";
  const names = (check?.names ?? []).map((n) => `{${n}}`).join(", ");
  const own = nativeName(locale);
  const form = pluralFormOf(phraseKey);
  return (
    <TextField
      className="min-w-0"
      isDisabled={isLocked || !needed}
      isInvalid={check !== null}
      name={`phrase-${locale}`}
      value={value}
      onChange={onChange}
    >
      <div className="flex items-center justify-between gap-2">
        <Label className="inline-flex min-w-0 items-center gap-x-1.5 type-small font-semibold">
          {name(locale)}
          {changed ? (
            <Pencil
              aria-label={t("ops.words.changedMark")}
              className="size-3 text-mark"
              role="img"
            />
          ) : null}
        </Label>
        <span
          aria-live="polite"
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap type-caption tabular-nums ${over ? "font-semibold text-danger" : "text-muted"}`}
          dir="ltr"
          id={`${id}-count`}
        >
          {over ? <CircleExclamation aria-hidden className="size-3" /> : null}
          {t("ops.words.count", { length: format.number(length), limit: format.number(limit) })}
        </span>
      </div>
      <div className="flex min-h-[22px] flex-wrap items-center gap-1">
        {own !== name(locale) ? (
          <bdi className="me-0.5 type-caption text-muted" dir={dir} lang={info.htmlLang}>
            {own}
          </bdi>
        ) : null}
        {locale === "en" ? <Tag tone="accent">{t("ops.words.sourceTag")}</Tag> : null}
        {dir === "rtl" ? <Tag>{t("ops.words.rtlTag")}</Tag> : null}
        {beta ? (
          <Tag tone="warning">
            <TriangleExclamation aria-hidden />
            {t("common.languageBeta")}
          </Tag>
        ) : null}
      </div>
      <TextArea
        aria-describedby={`${id}-count`}
        className={`min-h-28 ${TALL.has(info.script) ? "leading-7" : ""}`}
        dir={dir}
        lang={info.htmlLang}
        placeholder={
          !needed
            ? t("ops.words.notNeeded")
            : empty
              ? form
                ? t("ops.words.pluralNeeds", { language: name(locale), form })
                : t("ops.words.notWritten")
              : undefined
        }
        rows={3}
      />
      {check ? (
        <FieldError>
          {check.problem === "too_long"
            ? t("ops.words.tooLong", { group: t(`ops.words.group.${group}.one`), limit })
            : check.problem === "placeholder_missing"
              ? t("ops.words.addPlaceholder", { names })
              : check.problem === "placeholder_unknown"
                ? t("ops.words.extraPlaceholder", { names })
                : check.problem === "has_link"
                  ? t("ops.words.noLinks")
                  : check.problem === "has_markup"
                    ? t("ops.words.noMarkup")
                    : check.problem === "icu_broken"
                      ? t("ops.words.icuBroken")
                      : check.problem === "plural_other_missing"
                        ? t("ops.words.pluralOtherMissing")
                        : check.problem === "plural_form_invalid"
                          ? t("ops.words.pluralFormInvalid", {
                              language: name(locale),
                              forms: (check.forms ?? []).map((f) => `“${f}”`).join(", "),
                            })
                          : t("ops.words.emptyEnglish")}
        </FieldError>
      ) : null}
      {isUnread(value, beta) ? (
        <p className="flex items-center gap-1.5 type-caption font-medium text-warning-soft-foreground">
          <TriangleExclamation aria-hidden className="size-3 shrink-0" />
          {t("ops.words.unread")}
        </p>
      ) : null}
      <p className="type-caption text-muted">
        {t("ops.words.liveLabel")}{" "}
        <bdi dir={dir} lang={info.htmlLang}>
          {live.trim() === "" ? t("ops.words.notWrittenLive") : live}
        </bdi>
      </p>
    </TextField>
  );
}
