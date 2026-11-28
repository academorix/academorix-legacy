import { isApiError, type SitePreviewView } from "@academorix/api";
import { useMintPreviewView, type SitePreviewState } from "@academorix/api/react";
import type { SiteLocale } from "@academorix/domain";
import { Button, Spinner } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState } from "react";

import { EmptyState, ErrorState } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { initials } from "@/components/dashboard/presence/presence-avatars";

import { useCoeditPeers } from "./coedit-context";
import {
  DEVICE_WIDTH,
  previewEditingMarks,
  previewUrl,
  readPreviewMessage,
  type Device,
  type PreviewMissing,
  type ToPreview,
} from "./website-model";

/*
 * The live preview (plan §10): the real page from the sites Worker in an iframe, drawn at the
 * device width and scaled down (never cropped) when the column is narrower. The draft it shows
 * is the saved one: after each save the frame gets a fresh address. The address carries a
 * one-minute handle minted from the preview token (never the token), so every load (first mount,
 * save, renewal, Reload preview, a language or page switch) mints a new handle first. Messages to and from the page carry ids
 * only and are checked against the one site origin, both ways (the bridge on the page checks the
 * console's origin the same way).
 */

/**
 * How long the page has to say "ready" before it counts as not framed. A missing page or an
 * expired token answers without the frame-allowing header (it applies to 200 only), so the
 * browser blocks the frame and no bridge ever speaks.
 */
export const READY_WITHIN_MS = 8000;

/** The narrowest width the desktop device is drawn at (the sites' phone menu starts below 768). */
const DESKTOP_MIN_WIDTH = 800;

export function PreviewFrame({
  origin,
  missing = null,
  preview,
  lang,
  defaultLocale,
  path,
  pageName,
  device,
  savedVersion,
  selectedSectionId,
  onSelect,
  onEscape,
  address = null,
  compact = false,
  bare = false,
  mint,
}: {
  /** The academy site's origin; null when this console has none configured. */
  origin: string | null;
  /** Which setting is missing when there is no origin (named in the "not set up" state). */
  missing?: PreviewMissing | null;
  preview: SitePreviewState;
  lang: SiteLocale;
  defaultLocale: SiteLocale;
  path: string;
  pageName: string;
  device: Device;
  /** Changes after every save: the frame reloads to show it. */
  savedVersion: number;
  selectedSectionId: string | null;
  onSelect: (sectionId: string) => void;
  /**
   * Escape was pressed inside the frame (the bridge forwards it as `academorix:escape`, from the
   * site origin only): do what Escape does elsewhere in the editor (clear the selection).
   */
  onEscape?: () => void;
  /** The page's public address without the scheme (`elite.sites.academorix.com/camps`). */
  address?: string | null;
  /** Phone width: no address line, the short draft strip. */
  compact?: boolean;
  /**
   * The work-surface canvas (owner rule of 16 Nov, W6): no address line above, and the desktop
   * width fills its column edge to edge with no card, ring or margin around it. A narrower
   * device (tablet, phone) is still drawn as a framed page centred in the column.
   */
  bare?: boolean;
  /**
   * Mints the frame's handle from the token: by default the saved draft's; Start passes one for a
   * document that is not saved (a new function = a new document, so the frame reloads).
   */
  mint?: (token: string) => Promise<SitePreviewView>;
}) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [boxSize, setBoxSize] = useState({ w: 0, h: 0 });
  // Bumped by Reload preview: a fresh handle and a remounted frame.
  const [reloads, setReloads] = useState(0);
  const draftView = useMintPreviewView();
  const mintView = mint ?? draftView;
  const [src, setSrc] = useState<string | null>(null);
  const [viewError, setViewError] = useState<unknown>(null);
  const token = preview.token;
  // A handle refused as not found usually means the token was replaced by a newer one (two
  // mints in flight): ask for one fresh token before showing the error, once per token.
  const renewedFor = useRef<string | null>(null);
  const renew = useRef(preview.renew);
  renew.current = preview.renew;

  // Every (re)load asks for a fresh handle and sets the frame's address from it. The previous
  // frame stays up until the new address is ready, so a save never blanks the page.
  useEffect(() => {
    if (!origin || !token) {
      setSrc(null);
      return;
    }
    let alive = true;
    mintView(token).then(
      (view) => {
        if (!alive) return;
        setViewError(null);
        setSrc(previewUrl(origin, view.handle, lang, defaultLocale, path));
      },
      (error) => {
        if (!alive) return;
        const refused = isApiError(error, "not_found");
        if (refused && renewedFor.current !== token) {
          renewedFor.current = token;
          renew.current();
          return;
        }
        setViewError(error);
      },
    );
    return () => {
      alive = false;
    };
  }, [
    origin,
    token,
    preview.expiresAt,
    lang,
    defaultLocale,
    path,
    savedVersion,
    reloads,
    mintView,
  ]);

  const send = (msg: ToPreview) => {
    if (origin && ready) frame.current?.contentWindow?.postMessage(msg, origin);
  };

  // The column's width and the height under the draft strip, for the scale.
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const below = area.current;
    if (!el) return;
    const measure = () =>
      setBoxSize((was) => {
        const w = el.clientWidth;
        const h = below?.clientHeight ?? el.clientHeight;
        return was.w === w && was.h === h ? was : { w, h };
      });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (below) ro.observe(below);
    measure();
    return () => ro.disconnect();
  }, []);

  // Messages from the page: only from our frame, from the site origin, in our shape.
  const select = useRef(onSelect);
  select.current = onSelect;
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    if (!origin) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const msg = readPreviewMessage(e, origin);
      if (msg?.type === "ready") setReady(true);
      else if (msg?.type === "select") select.current(msg.sectionId);
      else if (msg?.type === "academorix:escape") escape.current?.();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [origin]);

  // A new address (page, language, token) loads afresh; the bridge says ready again.
  useEffect(() => setReady(false), [src, reloads]);

  // No "ready" in time: the page was refused (missing, or the token ran out) and can't be framed.
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    setTimedOut(false);
    if (!src) return;
    const id = setTimeout(() => setTimedOut(true), READY_WITHIN_MS);
    return () => clearTimeout(id);
  }, [src, reloads]);
  const notFramed = timedOut && !ready;
  // A fresh token (the old one may be the reason), then a fresh frame.
  const reloadPreview = () => {
    preview.renew();
    setReloads((n) => n + 1);
  };

  // The selection follows the editor.
  useEffect(() => {
    send({ source: "academorix-editor", type: "select", sectionId: selectedSectionId });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `send` reads the latest state
  }, [selectedSectionId, ready]);

  // Who else is editing which section (lead decision A3; canvas EditorCoedit): the mark in the
  // preview, sent when it changes and when the page says ready. Nothing outside the shared draft.
  const peers = useCoeditPeers();
  const marks = peers
    ? previewEditingMarks(
        peers,
        (names, more, count) =>
          more > 0
            ? t("console.website.coedit.editingSectionMore", { names, count: more })
            : t("console.website.coedit.editingSection", { names, count }),
        initials,
      )
    : [];
  const marksKey = JSON.stringify(marks);
  useEffect(() => {
    if (!peers && marksKey === "[]") return;
    send({ source: "academorix-editor", type: "editing", marks: JSON.parse(marksKey) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `send` reads the latest state
  }, [marksKey, ready]);

  const width = DEVICE_WIDTH[device];
  // Desktop is drawn at least 800 px wide (a page narrower than that would switch to its phone
  // menu), so a narrow column shows the desktop page scaled down, as the board draws it.
  const drawnWidth =
    width ?? (boxSize.w && boxSize.w < DESKTOP_MIN_WIDTH ? DESKTOP_MIN_WIDTH : null);
  const scale = drawnWidth && boxSize.w && boxSize.w < drawnWidth ? boxSize.w / drawnWidth : 1;

  // The iframe is what is drawn (not a placeholder state).
  const error = preview.error ?? viewError;
  const framed = !!origin && !error && !!src && !notFramed;
  let body;
  if (!origin)
    body = (
      <EmptyState
        pictogram="venue"
        title={t("console.website.preview.notSetUp")}
        why={t(`console.website.preview.missing.${missing ?? "apex"}`)}
      />
    );
  else if (error) body = <ErrorState compact error={error} onRetry={reloadPreview} />;
  else if (notFramed)
    body = (
      <EmptyState
        action={
          <Button size="sm" variant="secondary" onPress={reloadPreview}>
            {t("console.website.preview.reload")}
          </Button>
        }
        pictogram="venue"
        title={t("console.website.preview.failed")}
        why={t("console.website.preview.failedWhy")}
      />
    );
  else if (!src)
    body = (
      <div className="flex h-full items-center justify-center">
        <Spinner aria-label={t("console.website.preview.loading")} />
      </div>
    );
  else
    body = (
      <iframe
        key={reloads}
        ref={frame}
        className="block border-0 bg-background"
        referrerPolicy="origin"
        sandbox="allow-scripts allow-same-origin"
        src={src}
        style={{
          width: drawnWidth ?? "100%",
          height: scale < 1 ? boxSize.h / scale : "100%",
          transform: scale < 1 ? `scale(${scale})` : undefined,
          // rtl-physical: the frame box is laid out left to right (see the wrapper's dir)
          transformOrigin: "top left",
        }}
        title={t("console.website.preview.frameTitle", {
          page: pageName,
          device: t.dynamic(`console.website.device.${device}`, device),
        })}
      />
    );

  const deviceName = t.dynamic(`console.website.device.${device}`, device);
  const fit =
    !width || scale < 1
      ? t("console.website.preview.fitted", { device: deviceName })
      : t("console.website.preview.actual", { device: deviceName, width });

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      {compact || bare || !origin ? null : (
        <div className="mb-2 flex min-w-0 items-center gap-2">
          <span className="type-caption min-w-0 truncate font-mono! text-muted" dir="ltr">
            {address}
          </span>
          <span className="min-w-0 flex-1" />
          <span className="type-caption shrink-0 text-muted">{fit}</span>
        </div>
      )}
      {/* Left to right around the frame on purpose: the scaled frame is anchored at its top-left
          corner; the page inside keeps its own direction. The empty, error and loading states are
          console text and follow the console's direction. */}
      <div
        ref={box}
        className="flex min-h-0 w-full flex-1 justify-center overflow-hidden"
        dir={framed ? "ltr" : undefined}
      >
        <div
          className={clsx(
            "flex h-full flex-col overflow-hidden bg-background",
            bare && !width ? "" : "rounded-surface ring-1 ring-separator",
            !width && "w-full",
          )}
          style={width ? { width: Math.min(width, boxSize.w || width) } : undefined}
        >
          {framed ? (
            <div
              className="type-caption flex min-h-8 shrink-0 items-center justify-center bg-warning-soft px-4 py-1 text-center text-warning-soft-foreground"
              role="status"
            >
              {t(compact ? "console.website.preview.stripShort" : "console.website.preview.strip")}
            </div>
          ) : null}
          <div ref={area} className="relative min-h-0 flex-1 overflow-hidden">
            {body}
          </div>
        </div>
      </div>
    </div>
  );
}
