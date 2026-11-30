import { fetchDownload, type FileDownload } from "@academorix/oversight-api";
import { useCreateDownload, useCreatePreview } from "@academorix/oversight-api/react";
import { ArrowUpRightFromSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  dropAfterMs,
  linkFailureOf,
  NEW_TAB_FEATURES,
  opensAsBlob,
  retryableFailure,
  type LinkFailure,
  type LinkState,
} from "@/functions/signed-link.function";

/*
 * Opening a stored file (apps/academorix/docs/src/internal/standards/ui.md "Files"): the signed link is asked for on the press
 * (`createDownload`, a new link each time), opened in a new tab with `noopener`, and never kept: it is
 * not put in the query cache (the call is withheld), the address, storage or a log, and the page lets it
 * go the moment it ends. The demo's object store has no address a browser can open, so there its bytes
 * are fetched into a blob and the blob opens. A link that ended gets a plain "Open again".
 */

/** A saved file's blob URL lives as long as the link it came from, and is revoked with the page. */
function useBlobUrls() {
  const urls = useRef<string[]>([]);
  useEffect(
    () => () => {
      for (const url of urls.current) URL.revokeObjectURL(url);
      urls.current = [];
    },
    [],
  );
  return useCallback((blob: Blob, lastsMs: number) => {
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      urls.current = urls.current.filter((u) => u !== url);
    }, lastsMs);
    return url;
  }, []);
}

/** The state of one opening, and the call that makes it. */
export function useSignedLink() {
  const create = useCreateDownload();
  const keep = useBlobUrls();
  const [state, setState] = useState<LinkState>({ phase: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The link is dropped from the page's memory the moment it ends.
  useEffect(() => {
    if (state.phase !== "opened") return;
    const id = window.setTimeout(
      () => setState({ phase: "ended" }),
      dropAfterMs(state.expiresAt, Date.now()),
    );
    return () => window.clearTimeout(id);
  }, [state]);

  const open = useCallback(
    async (fileId: string): Promise<boolean> => {
      setState({ phase: "opening" });
      try {
        const link: FileDownload = await create.mutateAsync({ fileId });
        const lasts = Math.max(1000, Date.parse(link.expiresAt) - Date.now());
        if (opensAsBlob(link.url)) {
          const blob = await fetchDownload(link);
          window.open(keep(blob, lasts), "_blank", NEW_TAB_FEATURES);
        } else window.open(link.url, "_blank", NEW_TAB_FEATURES);
        if (alive.current) setState({ phase: "opened", expiresAt: link.expiresAt });
        return true;
      } catch (error) {
        const failure = linkFailureOf(error);
        if (alive.current) setState(failure ? { phase: "failed", failure } : { phase: "idle" });
        return false;
      }
    },
    [create, keep],
  );

  return {
    state,
    open,
    isPending: state.phase === "opening",
    reset: useCallback(() => setState({ phase: "idle" }), []),
  };
}

/** The words under the button for where the opening stands (nothing while idle). */
export function useLinkWords() {
  const { t, td } = useI18n();
  const { time } = useFmt();
  return (state: LinkState): string => {
    switch (state.phase) {
      case "opened":
        return t("oversight.link.opened", { time: time(state.expiresAt) });
      case "ended":
        return t("oversight.link.ended");
      case "failed":
        return td(`oversight.link.failed.${state.failure}`, t("oversight.link.failed.unknown"));
      default:
        return "";
    }
  };
}

/**
 * The button that opens a stored file in a new tab. `fileId` is the file the server named (an
 * opening's `fileId`); the button says what it opens and, after, until when the link works.
 */
export function OpenFileButton({
  fileId,
  name,
  variant = "secondary",
  onOpened,
}: {
  fileId: string | undefined;
  /** The file's name, for the button's accessible name. */
  name: string;
  variant?: "primary" | "secondary" | "tertiary";
  onOpened?: () => void;
}) {
  const { t } = useI18n();
  const link = useSignedLink();
  const words = useLinkWords();
  const line = words(link.state);
  const again = link.state.phase === "opened" || link.state.phase === "ended";
  const failure: LinkFailure | null = link.state.phase === "failed" ? link.state.failure : null;
  const retry = failure !== null && retryableFailure(failure);
  if (!fileId) return null;
  return (
    <div className="space-y-1">
      <Button
        aria-label={t(again || retry ? "oversight.link.againNamed" : "oversight.link.openNamed", {
          name,
        })}
        isPending={link.isPending}
        size="sm"
        variant={variant}
        onPress={() => void link.open(fileId).then((ok) => ok && onOpened?.())}
      >
        <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
        {t(again || retry ? "oversight.link.again" : "oversight.link.open")}
      </Button>
      <p
        aria-live="polite"
        className={failure && !retry ? "text-xs text-danger" : "text-xs text-muted"}
        role="status"
      >
        {line}
      </p>
    </div>
  );
}

/**
 * A preview of a stored image (a brand logo the draft holds): the bytes come through a signed link
 * into a blob this page holds, never the link itself. `null` while there is none, `failed` when it
 * could not be fetched. The link is a preview (`createPreview`: a minute, not recorded as a download),
 * never a download.
 */
export function useFilePreview(fileId: string | undefined) {
  const create = useCreatePreview();
  const [shown, setShown] = useState<{ fileId: string; url: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const made = useRef<string | null>(null);
  const { mutateAsync } = create;
  useEffect(() => {
    if (!fileId) return;
    let cancelled = false;
    void (async () => {
      try {
        const link = await mutateAsync({ fileId });
        const blob = await fetchDownload(link);
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        if (made.current) URL.revokeObjectURL(made.current);
        made.current = url;
        setFailed(null);
        setShown({ fileId, url });
      } catch {
        if (!cancelled) setFailed(fileId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileId, mutateAsync]);
  useEffect(
    () => () => {
      if (made.current) URL.revokeObjectURL(made.current);
    },
    [],
  );
  return {
    url: fileId && shown?.fileId === fileId ? shown.url : null,
    failed: fileId !== undefined && failed === fileId,
  };
}

/**
 * An image a read handed as a link signed for that read (the inspector's official photo at an academy's door),
 * drawn from this page's memory only: a link the demo's store serves is fetched into a blob (revoked
 * on leaving); a real signed link is drawn as it is and ends by itself.
 */
export function useSignedImage(url: string | null): { src: string | null; failed: boolean } {
  const [drawn, setDrawn] = useState<{ from: string; src: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!url || !opensAsBlob(url)) return;
    let cancelled = false;
    let made: string | null = null;
    void fetchDownload({ url, contentType: "image/jpeg" }).then(
      (blob) => {
        if (cancelled) return;
        made = URL.createObjectURL(blob);
        setDrawn({ from: url, src: made });
      },
      () => {
        if (!cancelled) setFailed(url);
      },
    );
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  if (!url) return { src: null, failed: false };
  if (!opensAsBlob(url)) return { src: url, failed: false };
  return { src: drawn?.from === url ? drawn.src : null, failed: failed === url };
}
