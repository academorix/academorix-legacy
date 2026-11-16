import { useSaveSiteWord, useSiteWords } from "./wording-api";
import {
  SITE_WORD_GROUPS,
  checkOverride,
  fillWord,
  wordLength,
  wordPlaceholders,
  type SiteLocale,
  type SiteWordCheck,
  type SiteWordGroup,
} from "@academorix/domain";
import { ArrowRotateLeft, CircleCheck, CircleInfo, Globe, Pencil } from "@gravity-ui/icons";
import { Button, Input, Label, Skeleton, TextArea, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";

import { OverlaySheet } from "@/components/dashboard/drawer";
import { frameVars } from "@/components/dashboard/settings/branding-editor/preview-frame";
import { ErrorState, Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { useDrawerWidth } from "./drawer-width";
import { EditorDrawer, EditorSegment } from "./editor-bits";
import { NATIVE_LANGUAGE, dirOf } from "./fields";
import { useStagedTheme } from "./samples";

/*
 * The Words drawer (canvas EditorWords): the academy's own words for a fixed list of phrases (main
 * buttons, small labels above headings, the sticky bar, the booking form, the emails to families),
 * in one language at a time. Each phrase shows the platform's default, the academy's words with
 * their count against the limit THE SERVER enforces (`SITE_WORD_LIMITS` by kind, `OVERRIDABLE_PHRASES`
 * for the list: the board's 28 / 32 are samples), a preview of how it looks, and "Back to default".
 * Words save as you go (one phrase, one language, `PUT /marketing/site/v2/words`); "Done" is off
 * while a phrase is too long, has a link or markup. English never carries over to Arabic or
 * Russian: a phrase changed in one language and not another says so. Nothing here edits the
 * platform's words (Ops does); an academy's words are for ITS site and emails only.
 */

const SAVE_MS = 700;
type Saving = "saving" | "saved" | "failed";

export function WordsDrawer({
  isOpen,
  onOpenChange,
  lang,
  academyName,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The editor's own language when the drawer opens. */
  lang: SiteLocale;
  /** The academy's name, for the preview of a phrase that carries it. */
  academyName: string;
}) {
  const t = useT();
  const q = useSiteWords(isOpen);
  const width = useDrawerWidth("words", "narrow", "standard");
  const [locale, setLocale] = useState<SiteLocale>(lang);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const view = q.data;
  const fixed = useMemo(() => {
    if (!view) return false;
    return view.phrases.some((p) => problemsOf(p, locale, typed).some(blocking));
  }, [view, locale, typed]);

  return (
    <OverlaySheet
      ariaLabel={t("console.website.words.title")}
      isOpen={isOpen}
      size={width.size}
      onOpenChange={onOpenChange}
    >
      <EditorDrawer
        hideCancel
        footerStart={
          <Button variant="tertiary" onPress={() => onOpenChange(false)}>
            {t("console.website.words.cancel")}
          </Button>
        }
        footerEnd={
          fixed ? (
            <span className="type-caption text-danger">{t("console.website.words.fixFirst")}</span>
          ) : (
            <span className="type-caption text-muted">
              {t("console.website.words.savedAsYouGo")}
            </span>
          )
        }
        headerActions={width.button}
        primary={{
          label: t("console.website.words.done"),
          onPress: () => onOpenChange(false),
          isDisabled: fixed,
        }}
        title={t("console.website.words.title")}
        trail={t("console.website.words.title")}
      >
        {q.isPending ? (
          <div aria-busy className="grid gap-3">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-48 w-full rounded-lg" />
          </div>
        ) : q.isError || !view ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <div className="grid gap-5">
            <p className="type-small text-muted">
              {view.changed.en + view.changed.ar + view.changed.ru === 0
                ? t("console.website.words.introNone")
                : t("console.website.words.intro")}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <EditorSegment<SiteLocale>
                ariaLabel={t("console.website.words.language")}
                options={(["en", "ar", "ru"] as const).map((l) => {
                  const miss = view.missingIn.find((m) => m.locale === l)?.keys.length ?? 0;
                  const long = view.phrases.filter((p) =>
                    problemsOf(p, l, typed).some(blocking),
                  ).length;
                  const n = miss + long;
                  return {
                    id: l,
                    textValue: NATIVE_LANGUAGE[l],
                    label: (
                      <span className="flex items-center gap-1.5" lang={l}>
                        {NATIVE_LANGUAGE[l]}
                        {n > 0 ? (
                          <span
                            aria-label={t("console.website.words.needsCount", { count: n })}
                            className="type-caption rounded-full bg-warning-soft px-1.5 text-warning-soft-foreground"
                          >
                            {n}
                          </span>
                        ) : null}
                      </span>
                    ),
                  };
                })}
                value={locale}
                onChange={setLocale}
              />
              <StatusChip
                icon={view.changed[locale] > 0 ? CircleCheck : Globe}
                label={t("console.website.words.changedCount", {
                  count: view.changed[locale],
                  total: view.phrases.length,
                })}
                tone={view.changed[locale] > 0 ? "success" : "default"}
              />
            </div>
            {view.changed.en + view.changed.ar + view.changed.ru === 0 ? (
              <Notice kind="info">{t("console.website.words.noneYet")}</Notice>
            ) : (view.missingIn.find((m) => m.locale === locale)?.keys.length ?? 0) > 0 ? (
              <Notice kind="info">
                {t("console.website.words.missingIn", {
                  count: view.missingIn.find((m) => m.locale === locale)!.keys.length,
                  language: NATIVE_LANGUAGE[locale],
                })}
              </Notice>
            ) : null}
            {SITE_WORD_GROUPS.map((g) => {
              const phrases = view.phrases.filter((p) => p.group === g);
              if (!phrases.length) return null;
              return (
                <section key={g} aria-labelledby={`words-${g}`} className="grid gap-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="type-small font-semibold!" id={`words-${g}`}>
                      {t.dynamic(`console.website.words.group.${g}`, g)}
                    </h3>
                    <span className="type-caption text-muted">
                      {t.dynamic(`console.website.words.groupHint.${g}`, "")}
                    </span>
                  </div>
                  {phrases.map((p) => (
                    <PhraseCard
                      key={p.key}
                      academyName={academyName}
                      group={g}
                      locale={locale}
                      phrase={p}
                      typed={typed}
                      onTyped={(k, v) => setTyped((s) => ({ ...s, [k]: v }))}
                    />
                  ))}
                </section>
              );
            })}
          </div>
        )}
      </EditorDrawer>
    </OverlaySheet>
  );
}

type Phrase = NonNullable<ReturnType<typeof useSiteWords>["data"]>["phrases"][number];

const blocking = (c: SiteWordCheck) => c.problem !== "empty";
const keyOf = (locale: SiteLocale, key: string) => `${locale}:${key}`;

/** What is wrong with the words as they stand (typed, else saved) in one language. */
function problemsOf(p: Phrase, locale: SiteLocale, typed: Record<string, string>): SiteWordCheck[] {
  const text = typed[keyOf(locale, p.key)] ?? p.words[locale] ?? "";
  if (!text.trim()) return [];
  return checkOverride(
    { key: p.key, group: p.group, slot: p.slot, kind: "text", places: p.places, max: p.max },
    locale,
    text,
    p.defaults[locale],
  );
}

function PhraseCard({
  phrase: p,
  locale,
  group,
  typed,
  onTyped,
  academyName,
}: {
  phrase: Phrase;
  locale: SiteLocale;
  group: SiteWordGroup;
  typed: Record<string, string>;
  onTyped: (k: string, v: string) => void;
  academyName: string;
}) {
  const t = useT();
  const save = useSaveSiteWord();
  const k = keyOf(locale, p.key);
  const [state, setState] = useState<Saving | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const saved = p.words[locale] ?? "";
  const value = typed[k] ?? saved;
  const own = saved.trim() !== "";
  const problems = problemsOf(p, locale, typed).filter(blocking);
  const count = wordLength(value);
  const max = p.max[locale];
  const tooLong = problems.find((c) => c.problem === "too_long");
  const missingHere =
    !own &&
    (["en", "ar", "ru"] as const).some((l) => l !== locale && (p.words[l] ?? "").trim() !== "");
  const long = ["form", "emails"].includes(group) && max > 100;
  const vars = {
    name: academyName,
    date: t("console.website.words.sampleDate"),
    time: t("console.website.words.sampleTime"),
  };
  const shown = fillWord(value.trim() || p.defaults[locale], vars);

  const write = (text: string | null) => {
    setState("saving");
    save.mutate(
      { key: p.key, locale, text },
      {
        onSuccess: () => {
          setState("saved");
          if (text === null) onTyped(k, "");
        },
        onError: (e) => {
          setState("failed");
          notify.apiError(e);
        },
      },
    );
  };
  const onChange = (v: string) => {
    onTyped(k, v);
    setState(null);
    if (timer.current) clearTimeout(timer.current);
    const bad = v.trim() !== "" && checkOverride(asPhrase(p), locale, v, p.defaults[locale]).length;
    if (bad) return;
    if (v.trim() === saved.trim()) return;
    timer.current = setTimeout(() => write(v.trim() === "" ? null : v), SAVE_MS);
  };

  const chip = tooLong ? (
    <StatusChip icon={CircleInfo} label={t("console.website.words.chip.tooLong")} tone="danger" />
  ) : problems.length ? (
    <StatusChip icon={CircleInfo} label={t("console.website.words.chip.fix")} tone="danger" />
  ) : state === "saved" ? (
    <StatusChip icon={CircleCheck} label={t("console.website.words.chip.saved")} tone="success" />
  ) : own ? (
    <StatusChip icon={Pencil} label={t("console.website.words.chip.yours")} tone="success" />
  ) : missingHere ? (
    <StatusChip
      icon={Globe}
      label={t("console.website.words.chip.notChangedIn", { language: NATIVE_LANGUAGE[locale] })}
      tone="warning"
    />
  ) : (
    <StatusChip icon={Globe} label={t("console.website.words.chip.platform")} tone="default" />
  );

  const Field = long ? TextArea : Input;
  return (
    <div className="grid gap-2 rounded-(--r-control) bg-surface-secondary p-3">
      <div className="flex items-start justify-between gap-3">
        <span className="grid min-w-0 gap-0.5">
          <b className="type-small">
            {t.dynamic(`console.website.words.slot.${p.slot}.name`, p.slot)}
          </b>
          <span className="type-caption text-muted">
            {t.dynamic(`console.website.words.slot.${p.slot}.where`, "")}
          </span>
        </span>
        {chip}
      </div>
      <TextField isInvalid={problems.length > 0} value={value} onChange={onChange}>
        <div className="flex items-baseline justify-between gap-2">
          <Label className="text-[13px] font-semibold">
            {t("console.website.words.yourWords")}
          </Label>
          <span
            className={clsx(
              "type-caption font-medium! tabular-nums",
              tooLong ? "font-semibold text-danger" : "text-muted",
            )}
            dir="ltr"
          >
            {count} / {max}
          </span>
        </div>
        <Field
          className="resize-none"
          dir={dirOf(locale)}
          lang={locale}
          placeholder={t("console.website.words.samePlaceholder")}
          rows={long ? 3 : undefined}
        />
        {problems.length ? (
          <span className="type-caption flex flex-col gap-0.5 text-danger" role="alert">
            {problems.map((c) => (
              <span key={c.problem}>
                {t.dynamic(`console.website.words.problem.${c.problem}`, "", {
                  over: Math.max(0, (c.length ?? 0) - (c.limit ?? 0)),
                  names: (c.names ?? []).join(", "),
                })}
              </span>
            ))}
          </span>
        ) : null}
      </TextField>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-caption flex flex-wrap items-baseline gap-1.5 text-muted">
          {t("console.website.words.platformDefault")}
          <b className="font-semibold text-foreground" dir={dirOf(locale)} lang={locale}>
            <DefaultText text={p.defaults[locale]} />
          </b>
        </span>
        {own || value.trim() ? (
          <Button
            isDisabled={save.isPending}
            size="sm"
            variant="ghost"
            onPress={() => {
              if (timer.current) clearTimeout(timer.current);
              if (own) write(null);
              else onTyped(k, "");
            }}
          >
            <ArrowRotateLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />
            {t("console.website.words.backToDefault")}
          </Button>
        ) : null}
      </div>
      <Preview group={group} locale={locale} slot={p.slot} text={shown} />
    </div>
  );
}

const asPhrase = (p: Phrase) => ({
  key: p.key,
  group: p.group,
  slot: p.slot,
  kind: "text" as const,
  places: p.places,
  max: p.max,
});

/** The platform's words, a placeholder drawn as a chip ("Academy name"), never as braces. */
function DefaultText({ text }: { text: string }) {
  const t = useT();
  const names = wordPlaceholders(text);
  if (!names.length) return <>{text}</>;
  const parts = text.split(/(\{[A-Za-z][A-Za-z0-9_]*\})/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = /^\{(.+)\}$/.exec(part);
        return m ? (
          <span
            key={i}
            className="type-caption mx-0.5 rounded-md bg-default px-1.5 py-0.5 font-medium!"
          >
            {t.dynamic(`console.website.words.placeholder.${m[1]}`, m[1]!)}
          </span>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </>
  );
}

/** How the words look where they appear: a button, a small label, a bar line, a form note, a subject. */
function Preview({
  group,
  slot,
  text,
  locale,
}: {
  group: SiteWordGroup;
  slot: string;
  text: string;
  locale: SiteLocale;
}) {
  const t = useT();
  const { output } = useStagedTheme("light");
  return (
    <div className="flex items-center gap-2.5 rounded-(--r-control) bg-background px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--separator)]">
      <span className="shrink-0 type-caption font-semibold! text-muted">
        {t("console.website.words.preview")}
      </span>
      <div
        className="light flex min-w-0 flex-1 items-center rounded-(--r-mark) bg-background px-3 py-2.5 text-foreground"
        dir={dirOf(locale)}
        lang={locale}
        style={output ? frameVars(output, "light") : undefined}
      >
        {group === "buttons" ? (
          <span className="rounded-md bg-accent px-3.5 py-2.5 type-small font-semibold! text-accent-foreground">
            {text}
          </span>
        ) : group === "eyebrows" ? (
          <span className="flex items-center gap-1.5 type-caption font-bold! tracking-wider text-accent uppercase">
            <span aria-hidden className="inline-block h-3 w-1 -skew-x-12 bg-accent" />
            {text}
          </span>
        ) : slot === "emailSubject" ? (
          <span className="grid gap-0.5">
            <b className="type-caption">{t("console.website.words.subject")}</b>
            <span className="type-small">{text}</span>
          </span>
        ) : group === "form" ? (
          <span className="flex items-start gap-2 text-[12.5px] text-muted">
            <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
            {text}
          </span>
        ) : (
          <span className="type-small">{text}</span>
        )}
      </div>
    </div>
  );
}
