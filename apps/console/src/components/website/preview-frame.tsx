import type { SitePreviewState } from "@academorix/api/react";
import type { SiteLocale } from "@academorix/domain";
import { Button, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { EmptyState, ErrorState } from "@/components/platform";
import { useT } from "@/lib/i18n";

import {
  DEVICE_WIDTH,
  previewUrl,
  readPreviewMessage,
  type Device,
  type PreviewMissing,
  type ToPreview,
} from "./website-model";

/*
 * The live preview (plan §10): the real page from the sites Worker in an iframe, drawn at the
 * device width and scaled down (never cropped) when the column is narrower. The draft it shows
 * is the saved one: after each save the frame reloads. Messages to and from the page carry ids
 * only and are checked against the one site origin, both ways (the bridge on the page checks the
 * console's origin the same way).
 */

/**
 * How long the page has to say "ready" before it counts as not framed. A missing page or an
 * expired token answers without the frame-allowing header (it applies to 200 only), so the
 * browser blocks the frame and no bridge ever speaks.
 */
export const READY_WITHIN_MS = 8000;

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
}) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [boxSize, setBoxSize] = useState({ w: 0, h: 0 });
  // Remounts the frame when the page can't be told to reload (the bridge isn't up yet).
  const [reloads, setReloads] = useState(0);
  const src =
    origin && preview.token ? previewUrl(origin, preview.token, lang, defaultLocale, path) : null;

  const send = (msg: ToPreview) => {
    if (origin && ready) frame.current?.contentWindow?.postMessage(msg, origin);
  };

  // The column's size, for the scale.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setBoxSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Messages from the page: only from our frame, from the site origin, in our shape.
  const select = useRef(onSelect);
  select.current = onSelect;
  useEffect(() => {
    if (!origin) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const msg = readPreviewMessage(e, origin);
      if (msg?.type === "ready") setReady(true);
      else if (msg?.type === "select") select.current(msg.sectionId);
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

  // After a save: reload the page in place (keeps its scroll), or remount when it can't be told.
  const lastVersion = useRef(savedVersion);
  useEffect(() => {
    if (savedVersion === lastVersion.current) return;
    lastVersion.current = savedVersion;
    if (ready) send({ source: "academorix-editor", type: "reload" });
    else setReloads((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the version only
  }, [savedVersion]);

  const width = DEVICE_WIDTH[device];
  const scale = width && boxSize.w && boxSize.w < width ? boxSize.w / width : 1;

  // The iframe is what is drawn (not a placeholder state).
  const framed = !!origin && !preview.error && !!src && !notFramed;
  let body;
  if (!origin)
    body = (
      <EmptyState
        pictogram="venue"
        title={t("console.website.preview.notSetUp")}
        why={t(`console.website.preview.missing.${missing ?? "apex"}`)}
      />
    );
  else if (preview.error)
    body = <ErrorState compact error={preview.error} onRetry={reloadPreview} />;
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
          width: width ?? "100%",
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

  return (
    // Left to right around the frame on purpose: the scaled frame is anchored at its top-left
    // corner; the page inside keeps its own direction. The empty, error and loading states are
    // console text and follow the console's direction.
    <div
      ref={box}
      className="flex h-full min-h-0 w-full justify-center overflow-hidden"
      dir={framed ? "ltr" : undefined}
    >
      <div
        className={
          width
            ? "h-full overflow-hidden rounded-lg border border-separator bg-background shadow-sm"
            : "h-full w-full overflow-hidden bg-background"
        }
        style={width ? { width: Math.min(width, boxSize.w || width) } : undefined}
      >
        {body}
      </div>
    </div>
  );
}
