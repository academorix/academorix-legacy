import { isApiError, stableErrorCode } from "@academorix/api";
import type {
  WebsiteContentLocale,
  WebsiteLocaleStatus,
  WebsitePageKind,
  WebsitePageLanguages,
  WebsitePageRow,
} from "@academorix/api";
import {
  ArrowRotateRight,
  ArrowUpRightFromSquare,
  Calendar,
  ChevronRight,
  CircleCheck,
  CircleExclamation,
  Lock,
  Pencil,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button, Popover } from "@heroui/react";
import { useCallback, type ReactNode } from "react";
import { Link } from "react-router";

import { ToneChip } from "@/components/tone-chip";
import { useI18n } from "@/lib/i18n";
import { contentPartsStrings, type ContentPartsKey } from "@/lib/website/content-parts-strings";
import { LANGUAGE_STATE } from "@/lib/website/format";
import { commonStrings, useWebsiteT } from "@/lib/website/i18n";
import {
  isBetaLanguage,
  languageCode,
  MORE_LANGUAGES,
  PRIMARY_LANGUAGES,
  shortList,
  tallyLanguages,
} from "@/lib/website/site-languages";
import { whenText } from "@/lib/website/when";

/*
 * Ops > Website content screens: the small pieces Pages, Page detail, Structure, Redirects,
 * Activity and the overview share. The language chips of a page, its state chip, the page-kind
 * tag, a link that opens the editor in a new tab, the "could not load" frame the content bridge
 * needs (it names the content engine, not "the server") and the "no access" frame.
 */

/* ------------------------------------------------------------------------------------------ */
/* Words                                                                                      */
/* ------------------------------------------------------------------------------------------ */

const LANG_KEY: Readonly<Record<WebsiteContentLocale, ContentPartsKey>> = {
  en: "langEn",
  ar: "langAr",
  ru: "langRu",
  hi: "langHi",
  ur: "langUr",
  bn: "langBn",
  ml: "langMl",
  fil: "langFil",
  fa: "langFa",
  "zh-hans": "langZhHans",
  fr: "langFr",
  es: "langEs",
  "pt-br": "langPtBr",
  de: "langDe",
  tr: "langTr",
};

const KIND_KEY: Readonly<Record<WebsitePageKind, ContentPartsKey>> = {
  landing: "kindLanding",
  pricing: "kindPricing",
  product: "kindProduct",
  trust: "kindTrust",
  sport: "kindSport",
  solution: "kindSolution",
  enterprise: "kindEnterprise",
  legal: "kindLegal",
  resources: "kindResources",
  company: "kindCompany",
  other: "kindOther",
};

/** Words and formatters the content screens need: a language's name, a list of them, a moment. */
export function useContentWords() {
  const p = useWebsiteT(contentPartsStrings);
  const { formatLocale } = useI18n();
  const langName = useCallback((l: WebsiteContentLocale) => p(LANG_KEY[l]), [p]);
  const kindName = useCallback((k: WebsitePageKind) => p(KIND_KEY[k] ?? "kindOther"), [p]);
  const list = useCallback(
    (locales: readonly WebsiteContentLocale[]) =>
      new Intl.ListFormat(formatLocale, { style: "long", type: "conjunction" }).format(
        locales.map(langName),
      ),
    [formatLocale, langName],
  );
  /** A language list for one line: up to three names, then "and 11 more". */
  const listShort = useCallback(
    (locales: readonly WebsiteContentLocale[], max = 3) => {
      const { shown, more } = shortList(locales, max);
      const named = new Intl.ListFormat(formatLocale, {
        style: "long",
        type: "conjunction",
      }).format(shown.map(langName));
      return more > 0
        ? p("andMore", { languages: shown.map(langName).join(", "), count: more })
        : named;
    },
    [formatLocale, langName, p],
  );
  const when = useCallback(
    (iso: string | null | undefined) =>
      whenText(iso, formatLocale, { today: p("today"), yesterday: p("yesterday") }),
    [formatLocale, p],
  );
  return { p, formatLocale, langName, kindName, list, listShort, when };
}

/** A page's editor, as the server wrote it, when it is a safe address to open. */
export const safeHref = (url: string | null | undefined): string | null =>
  url && /^https:\/\/|^http:\/\/localhost[:/]/.test(url) ? url : null;

/** Copies a line to the clipboard; false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Languages and states                                                                       */
/* ------------------------------------------------------------------------------------------ */

/** The "Beta" mark of a language a native reader has not read yet: a word, never colour alone. */
export function BetaMark() {
  const { p } = useContentWords();
  return (
    <span className="rounded-control border border-separator px-1 text-[10px] font-semibold uppercase leading-4 text-muted">
      {p("betaMark")}
    </span>
  );
}

/** One language of a page: its code and, by icon and a spoken word, whether it is live, a draft or missing. */
export function LangPip({
  locale,
  state,
}: {
  locale: WebsiteContentLocale;
  state: WebsiteLocaleStatus;
}) {
  const c = useWebsiteT(commonStrings);
  const { p, langName } = useContentWords();
  const look = LANGUAGE_STATE[state];
  const text = p(isBetaLanguage(locale) ? "langPipBeta" : "langPip", {
    language: langName(locale),
    state: c(look.label),
  });
  return (
    <span aria-label={text} role="img" title={text}>
      <ToneChip icon={look.icon} label={languageCode(locale)} tone={look.tone} />
    </span>
  );
}

/**
 * The twelve languages after English, Arabic and Russian, behind one small button: it says how many there
 * are and how many are not live (with an icon, not only colour); it opens the list, each with its Beta
 * mark and state.
 */
export function MoreLanguages({ languages }: { languages: WebsitePageLanguages }) {
  const c = useWebsiteT(commonStrings);
  const { p, langName } = useContentWords();
  const tally = tallyLanguages(languages, MORE_LANGUAGES);
  const notLive = tally.draft + tally.missing;
  return (
    <Popover>
      <Button
        aria-label={p("moreAria", {
          published: tally.published,
          draft: tally.draft,
          missing: tally.missing,
        })}
        className="h-6 min-h-0 gap-1 px-1.5 text-xs"
        size="sm"
        variant="tertiary"
      >
        <span>{p("moreLanguages", { count: MORE_LANGUAGES.length })}</span>
        {notLive > 0 ? (
          <span className="ms-1 inline-flex items-center gap-0.5 text-warning">
            <TriangleExclamation aria-hidden className="size-3" />
            {p("moreNotLive", { count: notLive })}
          </span>
        ) : (
          <span className="ms-1 inline-flex items-center gap-0.5 text-success">
            <CircleCheck aria-hidden className="size-3" />
            {p("moreAllLive")}
          </span>
        )}
      </Button>
      <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" placement="bottom start">
        <Popover.Dialog aria-label={p("moreTitle")} className="space-y-2 p-3 outline-none">
          <Popover.Heading className="text-sm font-semibold">{p("moreTitle")}</Popover.Heading>
          <ul className="max-h-72 space-y-1 overflow-auto">
            {MORE_LANGUAGES.map((l) => {
              const look = LANGUAGE_STATE[languages[l] ?? "missing"];
              return (
                <li key={l} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{langName(l)}</span>
                    {isBetaLanguage(l) ? <BetaMark /> : null}
                  </span>
                  <ToneChip icon={look.icon} label={c(look.label)} tone={look.tone} />
                </li>
              );
            })}
          </ul>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * A page's languages as a compact row: English, Arabic and Russian each with its own state, then
 * "12 more languages" (see `MoreLanguages`). Fifteen columns would not fit a table.
 */
export function LangPips({ languages }: { languages: WebsitePageLanguages }) {
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1.5">
        {PRIMARY_LANGUAGES.map((l) => (
          <LangPip key={l} locale={l} state={languages[l]} />
        ))}
      </span>
      <MoreLanguages languages={languages} />
    </span>
  );
}

/** A page as a whole: published, changes waiting, a draft, missing a language, or scheduled. */
export function PageStatusChip({
  row,
  size,
}: {
  row: Pick<WebsitePageRow, "status" | "scheduledFor" | "missingLocales">;
  size?: "sm" | "md";
}) {
  const { p, list, when } = useContentWords();
  switch (row.status) {
    case "published":
      return (
        <ToneChip icon={CircleCheck} label={p("statusPublished")} size={size} tone="success" />
      );
    case "changes":
      return <ToneChip icon={Pencil} label={p("statusChanges")} size={size} tone="accent" />;
    case "draft":
      return <ToneChip icon={Pencil} label={p("statusDraft")} size={size} tone="default" />;
    case "missing_language":
      return (
        <ToneChip
          icon={TriangleExclamation}
          label={
            row.missingLocales.length > 3
              ? p("statusMissingMany", { count: row.missingLocales.length })
              : p("statusMissing", { languages: list(row.missingLocales) })
          }
          size={size}
          tone="warning"
        />
      );
    case "scheduled":
      return (
        <ToneChip
          icon={Calendar}
          label={p("statusScheduled", { when: when(row.scheduledFor) })}
          size={size}
          tone="default"
        />
      );
  }
}

/** The kind of page ("Landing", "Sport"): a tag, which says what kind; a chip says what state. */
export function KindTag({ kind }: { kind: WebsitePageKind }) {
  const { kindName } = useContentWords();
  return (
    <span className="inline-flex items-center rounded-control bg-surface-secondary px-1.5 py-0.5 text-xs font-medium text-muted">
      {kindName(kind)}
    </span>
  );
}

/** A path or address in the mono type; always left to right, even in Arabic. */
export function Address({ children }: { children: ReactNode }) {
  return (
    <code className="text-xs text-muted [overflow-wrap:anywhere]" dir="ltr">
      {children}
    </code>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Links that open the editor                                                                 */
/* ------------------------------------------------------------------------------------------ */

/**
 * The one link to an address outside Ops (ui.md 5e): a new tab with `rel="noopener noreferrer"`,
 * the arrow mark (the seen half) and "(opens in a new tab)" in the accessible name (the spoken
 * half). `look`: `button` (a small button, secondary by default), `link` (a quiet action link) or
 * `icon` (icon only: pass `label` for the name, the new-tab words are added). An address that is
 * not safe renders nothing. Every Website link out goes through here, never a bare anchor.
 */
export function ExternalLink({
  href,
  children,
  look = "button",
  variant = "secondary",
  icon = true,
  label,
}: {
  href: string | null | undefined;
  children?: ReactNode;
  look?: "button" | "link" | "icon";
  variant?: "primary" | "secondary" | "tertiary";
  icon?: boolean;
  /** The name of an icon-only link (`look="icon"`); the new-tab words follow it. */
  label?: string;
}) {
  const { p } = useContentWords();
  const safe = safeHref(href);
  if (!safe) return null;
  const common = { href: safe, rel: "noopener noreferrer", target: "_blank" } as const;
  if (look === "icon") {
    return (
      <a
        {...common}
        aria-label={`${label ?? ""} (${p("newTab")})`.trim()}
        className="inline-flex size-8 items-center justify-center rounded-control text-muted hover:bg-surface-secondary hover:text-foreground"
      >
        <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
      </a>
    );
  }
  return (
    <a
      {...common}
      className={
        look === "link"
          ? "inline-flex items-center gap-1 text-sm font-medium text-link"
          : `button button--${variant} button--sm`
      }
    >
      {children}
      {icon ? (
        <ArrowUpRightFromSquare
          aria-hidden
          className={`${look === "link" ? "size-3.5" : "size-4"} rtl:-scale-x-100`}
        />
      ) : null}
      <span className="sr-only">({p("newTab")})</span>
    </a>
  );
}

/** A button-looking link to an address outside Ops: `ExternalLink` with `look="button"`. */
export function ExternalButton({
  href,
  children,
  variant = "secondary",
  icon = true,
}: {
  href: string | null;
  children: ReactNode;
  variant?: "primary" | "secondary" | "tertiary";
  icon?: boolean;
}) {
  return (
    <ExternalLink href={href} icon={icon} variant={variant}>
      {children}
    </ExternalLink>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Frames                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/**
 * A read of the content bridge failed: names what did not load, says that the content engine may
 * not have answered (published pages are not affected), keeps the stable code as a reference.
 */
export function ContentError({
  what,
  error,
  onRetry,
}: {
  what: string;
  error?: unknown;
  onRetry: () => void;
}) {
  const c = useWebsiteT(commonStrings);
  const { p } = useContentWords();
  const code = stableErrorCode(error);
  const unavailable = code === "website_content_unavailable" || isApiError(error, "unavailable");
  return (
    <EmptyState role="alert">
      <EmptyState.Header>
        <EmptyState.Media>
          <CircleExclamation aria-hidden className="size-6 text-danger" />
        </EmptyState.Media>
        <EmptyState.Title>{p("errTitle", { what })}</EmptyState.Title>
        <EmptyState.Description>
          {unavailable ? p("errUnavailable") : p("errGeneric")}
        </EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button size="sm" variant="primary" onPress={onRetry}>
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {c("retry")}
          </Button>
          <Link
            className="inline-flex items-center gap-1 text-sm font-medium text-link"
            to="/health"
          >
            {c("openHealth")}
            <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
          {code ? (
            <code className="text-xs text-muted" dir="ltr">
              {p("errCode", { code })}
            </code>
          ) : null}
        </div>
      </EmptyState.Content>
    </EmptyState>
  );
}

/** The operator may not use this part of the site (the server answered `not_found`). */
export function NoAccess({ title }: { title: string }) {
  const { p } = useContentWords();
  return (
    <EmptyState role="status">
      <EmptyState.Header>
        <EmptyState.Media>
          <Lock aria-hidden className="size-6 text-muted" />
        </EmptyState.Media>
        <EmptyState.Title>{title}</EmptyState.Title>
        <EmptyState.Description>{p("noAccessBody")}</EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <Link className="button button--secondary button--sm" to="/health">
          {p("backToHealth")}
        </Link>
      </EmptyState.Content>
    </EmptyState>
  );
}
