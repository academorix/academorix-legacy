import { CloudSlash, Lock, Tray } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { onStepUpDone, openStepUp } from "@/components/step-up/step-up";
import { EmptyState } from "@/components/kit-console/empty-state";
import { useI18n } from "@/components/i18n/i18n";
import {
  useInspectorHost,
  useOutbox,
  useOutboxActions,
  useSignOutGuard,
} from "@/components/inspector-outbox/inspector-outbox";

/*
 * What the inspector app says about the phone and its queue, in the places every screen of the app and the
 * tablet share: the connection strip (the browser's word, and the server's: an answer that never came), the
 * notice of a queue that stopped for the person (a session that ended, a second factor the authority asks
 * for), the lock, and the hold on sign-out while anything waits. No screen draws these itself.
 */

/** The strip for no connection: saved on the phone, sent in order when it is back. */
export function InspectorNetworkNotice() {
  const { t } = useI18n();
  const outbox = useOutbox();
  const browserOffline = typeof navigator !== "undefined" && !navigator.onLine;
  if (!outbox.ready || outbox.online) return null;
  const waiting = outbox.counts.unsent;
  return (
    <Notice
      kind="warning"
      role="status"
      title={
        <span className="inline-flex items-center gap-1.5">
          <CloudSlash aria-hidden className="size-3.5" />
          {t(
            browserOffline
              ? "oversight.inspector.net.offline"
              : "oversight.inspector.net.unreachable",
          )}
        </span>
      }
    >
      {waiting > 0 ? t("oversight.inspector.net.waiting", { count: waiting }) : null}
    </Notice>
  );
}

/** The queue stopped for the person: say why, and what to press. */
export function InspectorPausedNotice() {
  const { t } = useI18n();
  const outbox = useOutbox();
  const actions = useOutboxActions();
  if (!outbox.ready || outbox.paused === null) return null;
  if (outbox.paused === "session")
    return (
      <Notice kind="warning" role="alert" title={t("oversight.inspector.paused.session.title")}>
        {t("oversight.inspector.paused.session.body")}
      </Notice>
    );
  return (
    <Notice kind="warning" role="alert" title={t("oversight.inspector.paused.stepUp.title")}>
      <span className="block">{t("oversight.inspector.paused.stepUp.body")}</span>
      <span className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onPress={() => openStepUp("second_factor")}>
          {t("oversight.inspector.paused.stepUp.confirm")}
        </Button>
        <Button size="sm" variant="ghost" onPress={actions.resume}>
          {t("oversight.inspector.paused.stepUp.resume")}
        </Button>
      </span>
    </Notice>
  );
}

/** A browser that cannot keep what it holds says so: the page must stay open until everything is sent. */
export function InspectorStorageNotice() {
  const { t } = useI18n();
  const outbox = useOutbox();
  if (!outbox.ready || outbox.persistent) return null;
  return <Notice kind="warning" role="note" title={t("oversight.inspector.notKept")} />;
}

/** The three notices together, for the head of the inspector app and of the tablet's visit. */
export function InspectorNotices() {
  return (
    <div className="space-y-2 empty:hidden">
      <InspectorNetworkNotice />
      <InspectorPausedNotice />
      <InspectorStorageNotice />
    </div>
  );
}

/**
 * The lock: the app is covered until the person confirms it is them with their second factor. What is
 * waiting keeps being sent behind it (the engine does not care about the cover).
 */
export function InspectorLock() {
  const { t } = useI18n();
  const host = useInspectorHost();
  const outbox = useOutbox();
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked || !host) return;
    return onStepUpDone(() => {
      setAsked(false);
      host.unlock();
    });
  }, [asked, host]);
  return (
    <div className="phone-app__scroll">
      <EmptyState
        action={
          <Button
            size="sm"
            variant="primary"
            onPress={() => {
              setAsked(true);
              openStepUp("second_factor");
            }}
          >
            {t("oversight.inspector.lock.unlock")}
          </Button>
        }
        icon={<Lock aria-hidden className="size-5" />}
        title={t("oversight.inspector.lock.title")}
        why={
          outbox.counts.unsent > 0
            ? `${t("oversight.inspector.lock.body")} ${t("oversight.inspector.lock.waiting", { count: outbox.counts.unsent })}`
            : t("oversight.inspector.lock.body")
        }
      />
    </div>
  );
}

/**
 * Sign-out held while anything waits: the sheet says how many, and offers the Outbox (to send, retry or
 * discard on purpose) and, for an inspector, the lock. Nothing is lost by signing out because nothing can.
 */
export function SignOutHold({ waiting, onClose }: { waiting: number; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const host = useInspectorHost();
  return (
    <OverlaySheet
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          {host ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                host.lock();
                onClose();
                void navigate("/inspector");
              }}
            >
              <Lock aria-hidden className="size-4" />
              {t("oversight.signOut.hold.lock")}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="primary"
            onPress={() => {
              onClose();
              void navigate("/inspector/outbox");
            }}
          >
            <Tray aria-hidden className="size-4" />
            {t("oversight.signOut.hold.outbox")}
          </Button>
        </>
      }
      title={t("oversight.signOut.hold.title")}
      width="narrow"
      onClose={onClose}
    >
      <p className="text-sm">{t("oversight.signOut.hold.body", { count: waiting })}</p>
    </OverlaySheet>
  );
}

/**
 * A sign-out that respects the queue: `request(signOut)` runs it when nothing waits (after the device
 * forgot what it kept) and opens the hold otherwise. Render `hold` once beside the control.
 */
export function useGuardedSignOut(): {
  request: (signOut: () => Promise<unknown>, then?: () => void) => void;
  hold: ReactNode;
} {
  const guard = useSignOutGuard();
  const [held, setHeld] = useState(false);
  return {
    request: (signOut, then) => {
      if (guard.waiting > 0) {
        setHeld(true);
        return;
      }
      void guard.run(signOut).then((done) => {
        if (done) then?.();
        else setHeld(true);
      });
    },
    hold: held ? <SignOutHold waiting={guard.waiting} onClose={() => setHeld(false)} /> : null,
  };
}
