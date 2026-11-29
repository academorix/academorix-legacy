import type { SiteEditorV2View } from "@academorix/api";
import { revokeAttemptKey, useMe, useRevertSiteV2, useUnpublishSite } from "@academorix/api/react";
import { useCallback, useState, type ReactNode } from "react";

import { notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { PublishConfirm, type PublishConfirmSpec } from "./publish-confirm";
import {
  ConfirmItsYou,
  forgetConfirmation,
  needsStepUp,
  recentlyConfirmed,
  STEP_UP_WINDOW_MINUTES,
  type StepUpWay,
} from "./widgets/confirm-its-you";

/*
 * Take the website offline; go back to the classic site (canvas EditorStepUp). Both change what
 * every visitor sees, so they open from the Publish menu and from Settings → Going back, and both
 * ask "Confirm it's you" FIRST (a passkey or a code), then the usual question ("Take the website
 * offline?", with "You are confirmed, <first name>."), then do it. A confirmation stands for 10
 * minutes on this device, so a second action in that time goes straight to its question. The
 * server decides all of it: if it still answers `step_up_required` the dialog opens again and the
 * same request (same idempotency key) is sent once more.
 */

export type GoingBackKind = "offline" | "classic";

export function useGoingBack({
  view,
  siteHost,
  onReverted,
  onBeforeRevert,
}: {
  view: SiteEditorV2View;
  siteHost: string | null;
  onReverted: () => void;
  /** Hold autosave while a revert runs; returns the way to let it go on again. */
  onBeforeRevert?: () => Promise<() => void>;
}): {
  /** Start one: the confirmation first, then the question. */
  start: (what: GoingBackKind) => void;
  /** The dialogs; render once. */
  dialogs: ReactNode;
  canOffline: boolean;
  canClassic: boolean;
} {
  const t = useT();
  const me = useMe();
  const unpublish = useUnpublishSite();
  const revert = useRevertSiteV2();
  // The step-up dialog, and the question that follows it (with how it was confirmed).
  const [stepUp, setStepUp] = useState<GoingBackKind | null>(null);
  const [ask, setAsk] = useState<{ what: GoingBackKind; way: StepUpWay } | null>(null);
  // The request being sent; its idempotency key stays the same across a step-up retry.
  const [attempt, setAttempt] = useState<{ what: GoingBackKind; key: string } | null>(null);

  const start = useCallback((what: GoingBackKind) => {
    const way = recentlyConfirmed();
    if (way) setAsk({ what, way });
    else setStepUp(what);
  }, []);

  const run = async (what: GoingBackKind, key: string) => {
    if (what === "offline") {
      try {
        const r = await unpublish.mutateAsync({ idempotencyKey: key });
        if (r.unpublished) notify.success(t("console.website.settings.offlineDone"));
      } catch (e) {
        if (needsStepUp(e)) return again(what, key);
        notify.apiError(e);
        throw e;
      }
      return;
    }
    // An edit still waiting to autosave must not follow the revert (it would carry the old
    // version, be refused and raise a false "someone else saved" notice).
    const resume = await onBeforeRevert?.();
    try {
      await revert.mutateAsync({ idempotencyKey: key });
      notify.success(t("console.website.settings.classicDone"));
      onReverted();
    } catch (e) {
      resume?.();
      if (needsStepUp(e)) return again(what, key);
      notify.apiError(e);
      throw e;
    }
  };

  /** The server wants a fresh factor after all: ask again, then send the same request. */
  const again = (what: GoingBackKind, key: string) => {
    forgetConfirmation();
    setAsk(null);
    setAttempt({ what, key });
    setStepUp(what);
  };

  const spec: PublishConfirmSpec | null = ask
    ? ask.what === "offline"
      ? {
          title: t("console.website.settings.offlineConfirmTitle"),
          subtitle: t.dynamic(`console.website.stepUp.confirmedWith.${ask.way}`, "", {
            minutes: STEP_UP_WINDOW_MINUTES,
          }),
          subtitlePlain: true,
          confirmedLine: t("console.website.stepUp.confirmedName", {
            name: me.data?.user.firstName ?? "",
          }),
          body: summary(
            t("console.website.settings.offline"),
            t("console.website.settings.offlineConfirmBody"),
          ),
          note: t("console.website.settings.offlineConfirmNote"),
          cancelLabel: t("console.website.settings.keepOnline"),
          confirmLabel: t("console.website.settings.takeOffline"),
          tone: "danger",
        }
      : {
          title: t("console.website.settings.classicConfirmTitle"),
          subtitle: t.dynamic(`console.website.stepUp.confirmedWith.${ask.way}`, "", {
            minutes: STEP_UP_WINDOW_MINUTES,
          }),
          subtitlePlain: true,
          confirmedLine: t("console.website.stepUp.confirmedName", {
            name: me.data?.user.firstName ?? "",
          }),
          body: summary(
            t("console.website.settings.classic"),
            t("console.website.settings.classicConfirmBody"),
          ),
          cancelLabel: t("console.website.settings.keepNewDesign"),
          confirmLabel: t("console.website.settings.goBack"),
          tone: "danger",
        }
    : null;

  const dialogs = (
    <>
      <ConfirmItsYou
        detail={siteHost ?? ""}
        isOpen={stepUp !== null}
        what={
          stepUp === "classic"
            ? t("console.website.settings.stepUp.classic")
            : t("console.website.settings.stepUp.offline")
        }
        why={t("console.website.stepUp.why", { minutes: STEP_UP_WINDOW_MINUTES })}
        onCancel={() => {
          setStepUp(null);
          setAttempt(null);
        }}
        onConfirmed={(way) => {
          const what = stepUp;
          setStepUp(null);
          if (!what) return;
          // The server refused after the question: send the same request again, now.
          if (attempt && attempt.what === what) {
            const key = attempt.key;
            setAttempt(null);
            void run(what, key).catch(() => undefined);
            return;
          }
          setAsk({ what, way });
        }}
      />
      <PublishConfirm
        isOpen={ask !== null}
        spec={spec}
        onConfirm={() => (ask ? run(ask.what, revokeAttemptKey()) : undefined)}
        onOpenChange={(open) => !open && setAsk(null)}
      />
    </>
  );

  return { start, dialogs, canOffline: view.published !== null, canClassic: view.canRevert };
}

/** The title and words of what is about to happen, on the dialog's raised box. */
function summary(title: string, body: string): ReactNode {
  return (
    <div className="flex flex-col gap-1.5 rounded-surface bg-surface-secondary p-3">
      <b className="type-small font-semibold!">{title}</b>
      <span className="type-small text-muted">{body}</span>
    </div>
  );
}
