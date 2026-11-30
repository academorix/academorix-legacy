import { stableErrorCode } from "@academorix/api";
import type { SiteDocumentV2, SiteLocale } from "@academorix/domain";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { BetaConfirm } from "./beta-confirm";
import { useLanguageName } from "./language-switch";
import {
  classifyPublishRefusal,
  type PublishRefusal,
  type RefusalInput,
} from "./publish-refusal.ts";
import { setPublishRefused } from "./publish-result";
import { usePlaceName } from "./publish-words";

/*
 * What Publish and Schedule do with a refusal the server answered before anything changed (owner,
 * 16 Nov): a plain sentence in the member's language with the place to fix it, never the server's
 * raw text, and for a Beta language nobody confirmed, the same Beta question the language chooser
 * asks, for the languages the server names. When the person confirms, the confirmation is written on
 * the draft (`betaConfirmed`), the editor waits for it to be saved and the publish is tried again
 * with the new version. `refuse(error, retry)` answers whether it handled the error; an error it
 * does not know goes on to the generic error toast.
 */

/** How long to wait for the confirmation to reach the saved draft before giving up. */
const SAVE_WAIT_MS = 20_000;

export interface PublishRefusals {
  /** True when the refusal was handled here (a notice, or the Beta question). */
  refuse: (e: unknown, retry: (version: number) => Promise<unknown>) => boolean;
  /** Mount it beside the dialog: the Beta question. */
  dialog: ReactNode;
}

export function usePublishRefusals({
  doc,
  lang,
  version,
  saved,
  onConfirmBeta,
}: {
  doc: SiteDocumentV2;
  lang: SiteLocale;
  /** The draft's saved version (what a publish sends). */
  version: number;
  /** Everything is saved: the version is current. */
  saved: boolean;
  /** Write the confirmation of these Beta languages on the draft (`betaConfirmed`). */
  onConfirmBeta: (locales: SiteLocale[]) => void;
}): PublishRefusals {
  const t = useT();
  const place = usePlaceName(doc, null, lang);
  const languageName = useLanguageName();
  const [asking, setAsking] = useState<{
    locales: SiteLocale[];
    retry: (version: number) => Promise<unknown>;
  } | null>(null);
  // The latest saved version, for a retry that waits for the draft to land.
  const current = useRef({ version, saved });
  // Kept in step once each render is committed (before the effect below that waits on it).
  useEffect(() => {
    current.current = { version, saved };
  });
  const waiting = useRef<{ from: number; done: () => void } | null>(null);
  /** The question was answered yes (its dialog closes itself afterwards, which is not a "no"). */
  const confirmed = useRef(false);
  useEffect(() => {
    const w = waiting.current;
    if (w && saved && version !== w.from) {
      waiting.current = null;
      w.done();
    }
  }, [saved, version]);

  const said = useCallback(
    (r: PublishRefusal): { sentence: string; placeName: string | null } => {
      const placeName = r.place ? place(r.place) : null;
      const field = r.field
        ? t.dynamic(
            `console.website.publish.field.${r.field}`,
            t("console.website.publish.field.text"),
          )
        : t("console.website.publish.field.text");
      return {
        placeName,
        sentence: t.dynamic(r.key, r.key, {
          place: placeName ?? t("console.website.publish.refusal.here"),
          field,
          language: r.key.endsWith(".write_in") && r.value ? languageName(r.value) : "",
          path: r.value ?? "",
        }),
      };
    },
    [place, t, languageName],
  );

  const refuse = (e: unknown, retry: (version: number) => Promise<unknown>): boolean => {
    const x = e as { code?: string; message?: string; extra?: unknown } | null;
    const r = classifyPublishRefusal(
      {
        code: x?.code,
        errorCode: stableErrorCode(e),
        message: x?.message,
        extra: (x?.extra ?? null) as RefusalInput["extra"],
      },
      doc,
    );
    // A version conflict has its own banner in the editor; the caller handles it.
    if (!r || r.kind === "changed") return false;
    if (r.action?.type === "beta" && r.action.locales.length) {
      setAsking({ locales: r.action.locales, retry });
      return true;
    }
    const s = said(r);
    setPublishRefused({
      sentence: s.sentence,
      more: r.more,
      action: r.action,
      placeName: s.placeName,
    });
    return true;
  };

  /** Confirmed: write it on the draft, wait for the save, publish again. */
  const confirm = async () => {
    if (!asking) return;
    const { locales, retry } = asking;
    const from = current.current.version;
    // Already on the draft (nothing to save): publish again as it is.
    const already = locales.every((l) => doc.betaConfirmed?.includes(l));
    if (!already)
      await new Promise<void>((done, fail) => {
        const timer = setTimeout(() => {
          waiting.current = null;
          fail(new Error("not saved"));
        }, SAVE_WAIT_MS);
        waiting.current = {
          from,
          done: () => {
            clearTimeout(timer);
            done();
          },
        };
        onConfirmBeta(locales);
      }).catch((e: unknown) => {
        notify.warning(t("console.website.save.failed"));
        throw e;
      });
    confirmed.current = true;
    await retry(current.current.version);
  };

  const dialog = (
    <BetaConfirm
      languages={asking?.locales ?? []}
      open={asking !== null}
      onConfirm={confirm}
      onOpenChange={(open) => {
        if (open) return;
        // Not confirmed: the refusal stays on screen in words, with the way to Settings.
        if (asking && !confirmed.current) {
          setPublishRefused({
            sentence: t("console.website.publish.refusal.beta", {
              language: asking.locales.map(languageName).join(", "),
            }),
            more: 0,
            action: { type: "beta", locales: asking.locales },
            placeName: null,
          });
        }
        confirmed.current = false;
        setAsking(null);
      }}
    />
  );
  return { refuse, dialog };
}
