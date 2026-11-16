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

import { useI18n } from "@/lib/i18n";
import { blockingOf, checksOf, missingOf, neededIn } from "@/lib/words-check";
import { cutOff, lengthOf, WORD_LOCALES, type WordLocale } from "@/lib/words-text";
import { isChanged, sameLimit, type PerLocale, type WordRow } from "@/lib/words-view";

import { ArrowMark } from "./arrow-link";
import type { SiteWordCheck } from "@academorix/domain";

/*
 * One phrase, in English, Arabic (right to left) and Russian side by side: the draft words in a
 * field each with its count against the language's limit, the live words under it, and what
 * the phrase is used in. States on the board: changed from live, too long for a button (count in
 * red, the button as it is cut off), a lost placeholder (the field's error and "Send for approval
 * is off"), a language not written yet. The limits come with the phrase from the server.
 */
export function WordsEditor({
  row,
  text,
  locked,
  missingTotal,
  onChange,
  onBackToLive,
  onShowMissing,
  onSeeWhich,
}: {
  row: WordRow;
  /** The words as edited now (the draft, or what is being typed). */
  text: PerLocale<string>;
  /** A request is waiting for a decision: the draft cannot be edited. */
  locked: boolean;
  /** How many phrases lack a language (for the "show them" link). */
  missingTotal: number;
  onChange: (locale: WordLocale, value: string) => void;
  onBackToLive: () => void;
  onShowMissing: () => void;
  /** Open the list of academies that reword this phrase. */
  onSeeWhich: () => void;
}) {
  const { t, format } = useI18n();
  const limits = row.limits;
  const blocking = blockingOf(checksOf(row.key, row.kind, text, limits));
  const problem = blocking[0] ?? null;
  const current: WordRow = { ...row, text };
  const missing = missingOf(row.key, text);
  return (
    <section
      aria-label={t("ops.words.editorLabel")}
      className="space-y-4 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold" dir="auto">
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
                    ? t("ops.words.languageMissing", {
                        language: t(`ops.words.lang.${missing[0]!}`),
                      })
                    : t("ops.words.languagesMissing", { count: missing.length })}
                </Chip.Label>
              </Chip>
            ) : null}
          </div>
          <code className="block text-xs text-muted" dir="ltr">
            {row.key}
          </code>
        </div>
        <Dropdown>
          <Button
            isIconOnly
            aria-label={t("ops.words.moreFor", { key: row.key })}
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
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <span className="text-muted">{t("ops.words.usedIn")}</span>
        {row.usedIn.map((u) => (
          <Chip key={u} size="sm" variant="secondary">
            <Chip.Label>{t.dynamic(`ops.words.place.${u}`, u)}</Chip.Label>
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Person aria-hidden className="size-4" />
          {t("ops.words.overridden", { count: row.overrides })}
        </span>
        {row.overrides > 0 ? (
          <Button className="group" size="sm" variant="ghost" onPress={onSeeWhich}>
            {t("ops.words.seeWhich")}
            <ArrowMark />
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {WORD_LOCALES.map((l) => (
          <LocaleField
            key={l}
            check={blocking.find((c) => c.locale === l) ?? null}
            group={row.group}
            isLocked={locked}
            limit={limits[l]}
            live={row.live[l]}
            locale={l}
            needed={neededIn(row.key, l)}
            value={text[l]}
            onChange={(v) => onChange(l, v)}
          />
        ))}
      </div>

      {problem?.problem === "too_long" && row.group === "button" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-control bg-surface-secondary p-3">
          <span
            className="rounded-control bg-surface-tertiary px-3 py-1.5 text-sm font-semibold"
            dir={problem.locale === "ar" ? "rtl" : "ltr"}
            lang={problem.locale}
          >
            {cutOff(text[problem.locale], problem.limit ?? limits[problem.locale])}
          </span>
          <span className="text-xs text-muted">{t("ops.words.cutOff")}</span>
        </div>
      ) : null}

      {problem ? (
        <div
          className="flex items-center gap-3 rounded-control bg-danger-soft p-3 text-sm text-danger"
          role="alert"
        >
          <CircleExclamation aria-hidden className="size-4 shrink-0" />
          <span>{t("ops.words.sendOff")}</span>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 text-sm text-muted">
          <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>
            {sameLimit(limits)
              ? t("ops.words.limitSame", {
                  group: t(`ops.words.group.${row.group}.one`),
                  limit: format.number(limits.en),
                })
              : t("ops.words.limitEach", {
                  group: t(`ops.words.group.${row.group}.one`),
                  en: format.number(limits.en),
                  ar: format.number(limits.ar),
                  ru: format.number(limits.ru),
                })}{" "}
            {t("ops.words.placeholderNote", { example: "{academyName}" })}
          </p>
        </div>
      )}

      {missing.length > 0 && !problem ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-warning-soft p-3 text-sm"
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
    </section>
  );
}

function LocaleField({
  locale,
  value,
  live,
  limit,
  check,
  needed,
  isLocked,
  group,
  onChange,
}: {
  locale: WordLocale;
  value: string;
  live: string;
  limit: number;
  /** The problem that blocks a send in this language, if any. */
  check: SiteWordCheck | null;
  /** Whether this language needs the phrase (a plural form it lacks is not needed). */
  needed: boolean;
  isLocked: boolean;
  group: WordRow["group"];
  onChange: (value: string) => void;
}) {
  const { t, format } = useI18n();
  const id = useId();
  const length = lengthOf(value);
  const over = length > limit;
  const rtl = locale === "ar";
  const changed = value !== live;
  const empty = value.trim() === "";
  const names = (check?.names ?? []).map((n) => `{${n}}`).join(", ");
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
        <Label className="inline-flex min-w-0 items-center gap-1">
          {t(rtl ? "ops.words.lang.ar.rtl" : `ops.words.lang.${locale}`)}
          {changed ? (
            <Pencil
              aria-label={t("ops.words.changedMark")}
              className="size-3 text-muted"
              role="img"
            />
          ) : null}
        </Label>
        <span
          aria-live="polite"
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs tabular-nums ${over ? "font-semibold text-danger" : "text-muted"}`}
          dir="ltr"
          id={`${id}-count`}
        >
          {over ? <CircleExclamation aria-hidden className="size-3" /> : null}
          {t("ops.words.count", { length: format.number(length), limit: format.number(limit) })}
        </span>
      </div>
      <TextArea
        aria-describedby={`${id}-count`}
        className="resize-none border border-border bg-surface"
        variant="secondary"
        dir={rtl ? "rtl" : "ltr"}
        lang={locale}
        placeholder={
          !needed ? t("ops.words.notNeeded") : empty ? t("ops.words.notWritten") : undefined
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
                    : t("ops.words.emptyEnglish")}
        </FieldError>
      ) : null}
      <p className="text-xs text-muted">
        {t("ops.words.liveLabel")}{" "}
        <bdi dir={rtl ? "rtl" : "ltr"} lang={locale}>
          {live.trim() === "" ? t("ops.words.notWrittenLive") : live}
        </bdi>
      </p>
    </TextField>
  );
}
