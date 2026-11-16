import { useWidgetKeys } from "@academorix/api/react";
import type { SiteEditorV2View } from "@academorix/api";
import type { SiteLocale } from "@academorix/domain";
import { CircleInfo, Display, Smartphone, TriangleExclamation } from "@gravity-ui/icons";
import { Spinner } from "@heroui/react";
import { clsx } from "clsx";
import { Suspense, useEffect, useRef, useState, type ReactNode, type SVGProps } from "react";

import { Crest, Frame } from "@/components/dashboard/settings/branding-editor/preview-frame";
import { StatusChip } from "@/components/platform";
import { ExternalMark } from "@/components/platform/external-link";
import { useTheme } from "@/lib/theme";

import { useWidgetT, useWordsIn } from "./strings";
import {
  choiceLabel,
  draftKey,
  choicesOf,
  frameMessage,
  branchKeyOf,
  frameUrl,
  hostOf,
  sectionButton,
  sectionOf,
  siteLocales,
  textIn,
  WIDGET_SECTION,
  type WidgetDraft,
} from "./widgets-model";
import { EditorSegment } from "../editor-bits";

/*
 * The set-up drawer's live preview (canvas EmbedSetup / EmbedSnippet `.w6-pane`): the widget on a
 * plain sample page in a browser frame, in light or dark, in one of the website's languages (the
 * board's bar: Preview, the key chip, Light / Dark, EN / ع / RU).
 *
 * The real widget frame from the sites Worker is used when this console may frame it: the Worker
 * opens a frame to this environment's console origin (apps/sites lib/embed.ts `mayFrame`) and the
 * frame posts `ready` only there, so it is shown the moment that message arrives. Until then, and
 * wherever framing is refused, the preview is a drawn sample of the widget made from the
 * published website's own choices, marked "Sample". A test key is marked "Test key".
 */

const FRAME_ID = "console1";
/** How long to wait for the frame's `ready` before staying on the drawn sample. */
const FRAME_WAIT_MS = 4000;

type PreviewTheme = "light" | "dark";
type PreviewDevice = "phone" | "tablet" | "desktop";

/** How wide the sample page is drawn on each device (the pane caps it on narrow screens). */
const DEVICE_WIDTH: Record<PreviewDevice, string> = {
  phone: "max-w-[375px]",
  tablet: "max-w-[600px]",
  desktop: "max-w-[720px]",
};

/** The tablet glyph: the phone turned on its side (the icon set has no tablet). */
function Tablet(props: SVGProps<SVGSVGElement>) {
  return <Smartphone {...props} className={clsx(props.className, "rotate-90")} />;
}

export function WidgetPreview({
  view,
  origin,
  academyName,
  draft,
  stacked,
}: {
  view: SiteEditorV2View;
  origin: string | null;
  academyName: string;
  draft: WidgetDraft;
  /** Drawn above the step on narrow screens instead of beside the drawer. */
  stacked?: boolean;
}) {
  const w = useWidgetT();
  const { resolvedTheme } = useTheme();
  const keys = useWidgetKeys();
  const testKey = draftKey(keys.data?.keys, draft.keyId)?.kind === "test";
  const doc = view.published;
  const locales = siteLocales(doc);
  const fallbackLocale: SiteLocale = doc?.defaultLocale ?? "en";
  const [theme, setTheme] = useState<PreviewTheme>(
    draft.theme === "auto" ? resolvedTheme : draft.theme,
  );
  const [lang, setLang] = useState<SiteLocale>(
    draft.lang !== "auto" && locales.includes(draft.lang) ? draft.lang : fallbackLocale,
  );
  // A theme or language chosen in the steps moves the preview with it.
  useEffect(() => {
    if (draft.theme !== "auto") setTheme(draft.theme);
  }, [draft.theme]);
  useEffect(() => {
    if (draft.lang !== "auto" && locales.includes(draft.lang)) setLang(draft.lang);
    // `locales` is derived from the document on every render; its contents are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.lang, locales.join(",")]);

  const [device, setDevice] = useState<PreviewDevice>("desktop");
  const [live, setLive] = useState(false);
  const src =
    origin && doc
      ? frameUrl({
          origin,
          widget: draft.widget,
          look: draft.look,
          theme,
          lang,
          defaultLocale: fallbackLocale,
          id: FRAME_ID,
          only: branchKeyOf(view.branchKeys, draft.branch),
        })
      : null;

  const langShort: Record<SiteLocale, string> = {
    en: w("console.website.widgets.lang.short.en"),
    ar: w("console.website.widgets.lang.short.ar"),
    ru: w("console.website.widgets.lang.short.ru"),
  };

  return (
    <section
      aria-label={w("console.website.widgets.preview.label")}
      className={clsx(
        "flex min-h-0 min-w-0 flex-col bg-surface-secondary",
        stacked ? "rounded-xl border border-separator" : "h-full flex-1 border-e border-separator",
      )}
    >
      <div className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-2 border-b border-separator px-4 py-2">
        <b className="type-small font-semibold!">{w("console.website.widgets.preview.title")}</b>
        {testKey ? (
          <StatusChip
            icon={TriangleExclamation}
            label={w("console.website.widgets.preview.testKey")}
            tone="warning"
          />
        ) : null}
        {live ? null : (
          <StatusChip
            icon={CircleInfo}
            label={w("console.website.widgets.preview.sample")}
            tone="warning"
          />
        )}
        <span className="grow" />
        <EditorSegment<PreviewDevice>
          ariaLabel={w("console.website.widgets.preview.device")}
          options={[
            { id: "phone", icon: Smartphone },
            { id: "tablet", icon: Tablet },
            { id: "desktop", icon: Display },
          ].map((o) => ({
            id: o.id as PreviewDevice,
            icon: o.icon,
            label: null,
            textValue: w(`console.website.widgets.preview.device.${o.id}`),
          }))}
          value={device}
          onChange={setDevice}
        />
        <EditorSegment<PreviewTheme>
          ariaLabel={w("console.website.widgets.preview.theme")}
          options={[
            { id: "light", label: w("console.website.widgets.theme.light") },
            { id: "dark", label: w("console.website.widgets.theme.dark") },
          ]}
          value={theme}
          onChange={setTheme}
        />
        {locales.length > 1 ? (
          <EditorSegment<SiteLocale>
            ariaLabel={w("console.website.widgets.preview.language")}
            options={locales.map((l) => ({
              id: l,
              label: <span lang={l}>{langShort[l]}</span>,
              textValue: w(`console.website.widgets.lang.native.${l}`),
            }))}
            value={lang}
            onChange={setLang}
          />
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-6">
        <div
          className={clsx(
            "mx-auto w-full motion-safe:transition-[max-width] motion-safe:duration-200",
            DEVICE_WIDTH[device],
          )}
        >
          <Suspense
            fallback={
              <div className="grid min-h-48 place-items-center">
                <Spinner aria-label={w("console.website.widgets.preview.loading")} />
              </div>
            }
          >
            <SamplePage
              academyName={academyName}
              draft={draft}
              fallbackLocale={fallbackLocale}
              lang={lang}
              live={live}
              origin={origin}
              theme={theme}
              view={view}
            >
              {src ? (
                <LiveFrame
                  key={src}
                  origin={origin!}
                  src={src}
                  title={w(`console.website.widgets.frameTitle.${draft.widget}`, {
                    academy: academyName,
                  })}
                  onLive={setLive}
                />
              ) : null}
            </SamplePage>
          </Suspense>
        </div>
        <p className="type-caption text-center text-muted">
          {w(
            live
              ? "console.website.widgets.preview.captionLive"
              : "console.website.widgets.preview.caption",
          )}
        </p>
      </div>
    </section>
  );
}

/**
 * The real widget frame, kept invisible until it posts `ready` from the site's origin (the
 * Worker allowed this console to frame it). Its `resize` messages set its height.
 */
function LiveFrame({
  src,
  origin,
  title,
  onLive,
}: {
  src: string;
  origin: string;
  title: string;
  onLive: (live: boolean) => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [height, setHeight] = useState(320);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== ref.current?.contentWindow) return;
      const m = frameMessage(e.data, FRAME_ID);
      if (!m) return;
      if (m.type === "ready") setReady(true);
      else setHeight(m.height);
    };
    window.addEventListener("message", onMessage);
    const timer = setTimeout(() => setGaveUp(true), FRAME_WAIT_MS);
    return () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
    };
  }, [origin]);

  const showing = ready;
  useEffect(() => {
    onLive(showing);
    return () => onLive(false);
  }, [showing, onLive]);

  // Refused or never ready: nothing of the frame stays in the page.
  if (gaveUp && !ready) return null;
  return (
    // The frame is the site's own origin, never the console's: it keeps that origin (so its
    // messages can be checked against it) and runs its own small script; nothing of the console
    // is reachable from it.
    <iframe
      ref={ref}
      aria-hidden={showing ? undefined : true}
      className={clsx("block w-full border-0 bg-transparent", !showing && "sr-only")}
      loading="lazy"
      referrerPolicy="strict-origin"
      // oxlint-disable-next-line react/iframe-missing-sandbox
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      src={src}
      // The frame's own page declares no colour scheme (it is light), so the element says light
      // too: otherwise the browser paints an opaque white canvas behind a dark widget.
      style={{ height: showing ? height : 0, colorScheme: "light" }}
      tabIndex={showing ? undefined : -1}
      title={title}
    />
  );
}

/** The plain sample page around the widget, in the preview's theme, direction and language. */
function SamplePage({
  view,
  origin,
  academyName,
  draft,
  lang,
  fallbackLocale,
  theme,
  live,
  children,
}: {
  view: SiteEditorV2View;
  origin: string | null;
  academyName: string;
  draft: WidgetDraft;
  lang: SiteLocale;
  fallbackLocale: SiteLocale;
  theme: PreviewTheme;
  /** The live frame posted `ready`: it replaces the drawn widget. */
  live: boolean;
  /** The live frame, when there is one. */
  children?: ReactNode;
}) {
  const { output } = useTheme();
  const words = useWordsIn(lang);
  const phone = FORM_WIDGETS.has(draft.widget) ? contactPhone(view) : null;
  return (
    <Frame mode={theme} output={output}>
      <div
        className="flex flex-col gap-3.5 px-6 pt-5 pb-6"
        dir={lang === "ar" ? "rtl" : "ltr"}
        lang={lang}
      >
        <b className="type-h3">
          {words(`console.website.widgets.sample.page.${draft.widget}.title`)}
        </b>
        <p className="type-small text-muted">
          {words(`console.website.widgets.sample.page.${draft.widget}.body`)}
        </p>
        <div className="relative">
          {children}
          {live ? null : (
            <DrawnWidget
              academyName={academyName}
              draft={draft}
              fallbackLocale={fallbackLocale}
              lang={lang}
              origin={origin}
              output={output}
              theme={theme}
              view={view}
              words={words}
            />
          )}
        </div>
        {phone ? (
          // The host page's own line under the form (canvas EmbedSetup), with the site's number.
          <p className="type-small text-muted">
            {words("console.website.widgets.sample.preferToTalk", {
              phone: "\u2068" + phone + "\u2069",
            })}
          </p>
        ) : null}
      </div>
    </Frame>
  );
}

/** The phone number of the published site's contact details, for the sample page's last line. */
function contactPhone(view: SiteEditorV2View): string | null {
  for (const page of view.published?.pages ?? [])
    for (const s of page.sections)
      if (s.kind === "contact" && !s.hidden && s.phone?.trim()) return s.phone.trim();
  return null;
}

type Words = ReturnType<typeof useWordsIn>;

/** The widgets a family fills in: the host page offers a call as well. */
const FORM_WIDGETS: ReadonlySet<string> = new Set(["trial", "register", "enquiry"]);

/** The widget drawn from the published website's own choices (what the frame would show). */
function DrawnWidget({
  view,
  origin,
  academyName,
  draft,
  lang,
  fallbackLocale,
  theme,
  output,
  words,
}: {
  view: SiteEditorV2View;
  origin: string | null;
  academyName: string;
  draft: WidgetDraft;
  lang: SiteLocale;
  fallbackLocale: SiteLocale;
  theme: PreviewTheme;
  output: ReturnType<typeof useTheme>["output"];
  words: Words;
}) {
  const kind = WIDGET_SECTION[draft.widget];
  const doc = view.published;
  const found = sectionOf(doc, kind);
  const items = choicesOf(doc, kind);
  const button = sectionButton(found?.section);
  const buttonLabel = button ? textIn(button.label, lang, fallbackLocale) : "";
  const title = words(`console.website.widgets.sample.title.${draft.widget}`);

  const body =
    items.length === 0 ? (
      <p className="type-small text-muted">{words("console.website.widgets.sample.nothing")}</p>
    ) : draft.widget === "trial" ? (
      <div className="flex flex-col gap-3">
        <ul className="flex flex-col gap-2">
          {items.slice(0, 4).map((c) => (
            <li key={c.ref} className="rounded-md border border-separator bg-background px-3 py-2">
              <b className="type-small block font-semibold!">
                {choiceLabel(c, lang, fallbackLocale)}
              </b>
              {c.place ? (
                <span className="type-caption text-muted">
                  {textIn(c.place, lang, fallbackLocale)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <SampleButton>
          {buttonLabel || words("console.website.widgets.sample.bookTrial")}
        </SampleButton>
        <span className="type-caption text-muted">
          {words("console.website.widgets.sample.bookNote")}
        </span>
      </div>
    ) : draft.widget === "open-day" ? (
      <div className="flex flex-wrap items-center gap-3 rounded-md bg-accent-soft px-3 py-3 text-accent-soft-foreground">
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="type-small font-semibold!">
            {choiceLabel(items[0]!, lang, fallbackLocale)}
          </b>
          {items[0]!.place ? (
            <span className="type-caption">{textIn(items[0]!.place, lang, fallbackLocale)}</span>
          ) : null}
        </span>
        <SampleButton>
          {buttonLabel || words("console.website.widgets.sample.bookPlace")}
        </SampleButton>
      </div>
    ) : draft.widget === "programmes" ? (
      <ul className={clsx("grid gap-2", draft.look !== "compact" && "sm:grid-cols-2")}>
        {items.slice(0, 4).map((c) => (
          <li
            key={c.ref}
            className="flex flex-col gap-1 rounded-md border border-separator bg-background px-3 py-2"
          >
            <b className="type-small font-semibold!">{choiceLabel(c, lang, fallbackLocale)}</b>
            {c.description ? (
              <span className="type-caption text-muted">
                {textIn(c.description, lang, fallbackLocale)}
              </span>
            ) : null}
            {button ? (
              <span className="type-caption font-semibold! text-link">
                {buttonLabel || words("console.website.widgets.sample.register")}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    ) : draft.widget === "branches" ? (
      <ul className="flex flex-col gap-2">
        {items.slice(0, 4).map((c) => (
          <li key={c.ref} className="rounded-md border border-separator bg-background px-3 py-2">
            <b className="type-small block font-semibold!">
              {choiceLabel(c, lang, fallbackLocale)}
            </b>
            {c.address ? (
              <span className="type-caption block text-muted">
                {textIn(c.address, lang, fallbackLocale)}
              </span>
            ) : null}
            {/* Directions opens the map in a new tab: the drawn link carries the external mark. */}
            <span className="type-caption inline-flex items-center gap-1 font-semibold! text-link">
              {words("console.website.widgets.sample.directions")}
              <ExternalMark className="size-3" />
            </span>
          </li>
        ))}
      </ul>
    ) : (
      <ul className="flex flex-col divide-y divide-separator rounded-md border border-separator bg-background">
        {items.slice(0, 6).map((c) => (
          <li key={c.ref} className="type-small px-3 py-2">
            {choiceLabel(c, lang, fallbackLocale)}
          </li>
        ))}
      </ul>
    );

  const card = (
    <div
      aria-label={words(`console.website.widgets.frameTitle.${draft.widget}`, {
        academy: academyName,
      })}
      className={clsx(
        "flex flex-col gap-4",
        draft.look === "card" && "rounded-lg border border-separator bg-surface p-4 shadow-sm",
        draft.look === "compact" &&
          "mx-auto w-full max-w-[320px] rounded-lg border border-separator bg-surface p-3",
      )}
      role="region"
    >
      <div className="flex items-center gap-3">
        <Crest academyName={academyName} mode={theme} output={output} size={28} />
        <span className="flex min-w-0 flex-col">
          <b className="type-small font-semibold!">{title}</b>
          <span className="type-caption text-muted">{academyName}</span>
        </span>
      </div>
      {body}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-3">
        <span className="type-caption text-muted">
          {words("console.website.widgets.sample.powered")}
        </span>
        {origin ? (
          <span className="type-caption font-mono! text-muted" dir="ltr" translate="no">
            {hostOf(origin)}
          </span>
        ) : null}
      </div>
    </div>
  );

  if (draft.mode === "inline") return card;
  // A button that opens it: the host page's button, and the widget over a dimmed page.
  return (
    <div className="relative flex min-h-[420px] flex-col items-start gap-3">
      <SampleButton>{buttonLabel || title}</SampleButton>
      <span aria-hidden className="absolute inset-0 rounded-lg bg-foreground opacity-20" />
      <div className="absolute inset-x-3 top-12 rounded-lg bg-surface shadow-overlay">{card}</div>
    </div>
  );
}

/** A drawn button: it looks like the widget's own, but it is a picture (nothing to press). */
function SampleButton({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex min-h-10 w-fit items-center rounded-lg bg-accent px-4 type-small font-semibold! text-accent-foreground">
      {children}
    </span>
  );
}
