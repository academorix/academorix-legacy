import { Button, Skeleton } from "@heroui/react";
import { useSyncExternalStore, type ReactNode } from "react";

import type { PictogramName } from "@/components/dashboard/pictogram";
import type { SpotName } from "@/components/dashboard/spot-illustration";
import { useT } from "@/components/i18n/i18n";

import { EmptyState } from "../empty-state";
import { ErrorState } from "../error-state";
import { StatePage } from "../state-page";

import { resolvePageState, type PageStateInput, type PageStateKind } from "./page-states-model";
import { useAfterDelay } from "./use-after-delay";

/*
 * The shared page states (R1-10): one component draws loading (a skeleton only after 300 ms),
 * empty, failed, no access and offline, and renders its children when the page has data (the
 * success state is the page itself; a finished step uses `SuccessState`). Built from `EmptyState`
 * and `ErrorState`, so a page never hand-draws its own. Failed, no access and offline replace the page,
 * so they carry the brand illustration (apps/academorix/docs/src/internal/standards/ui.md, "Full-page states always carry a brand
 * illustration"); offline has no drawing of its own and takes `error`, the nearest.
 */

const subscribe = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

/** `navigator.onLine`, live. */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );

export interface PageStateProps extends Omit<PageStateInput, "online"> {
  /** What an empty page says: what is empty, why, and the one thing to do. */
  empty?: {
    title: string;
    why?: ReactNode;
    action?: ReactNode;
    pictogram?: PictogramName;
    /** A brand spot illustration instead of the pictogram (an empty inbox, a first run). */
    illustration?: SpotName;
  };
  /** The words a screen reader hears while loading (default: "Loading"). */
  label?: string;
  /** How many placeholder rows the default skeleton draws. */
  rows?: number;
  onRetry?: () => void;
  /** Replaces the default skeleton rows. */
  skeleton?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function PageState({
  empty,
  onRetry,
  skeleton,
  label,
  rows = 4,
  className,
  children,
  ...input
}: PageStateProps) {
  const t = useT();
  const online = useOnline();
  const state: PageStateKind = resolvePageState({ ...input, online });
  const showSkeleton = useAfterDelay(state === "loading");

  if (state === "success" || (state === "empty" && !empty)) return children ?? null;
  if (state === "loading")
    return (
      <div
        aria-busy="true"
        className={className ?? "min-h-40"}
        data-page-state="loading"
        role="status"
      >
        <span className="sr-only">{label ?? t("console.state.loading")}</span>
        {showSkeleton
          ? (skeleton ?? (
              <div aria-hidden className="space-y-3 py-2">
                {Array.from({ length: rows }, (_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="size-5 shrink-0 motion-reduce:animate-none" />
                    <Skeleton className="h-3 flex-1 motion-reduce:animate-none" />
                    <Skeleton className="h-3 w-24 motion-reduce:animate-none" />
                  </div>
                ))}
              </div>
            ))
          : null}
      </div>
    );
  if (state === "empty" && empty)
    return (
      <div data-page-state="empty">
        <EmptyState className={className} {...empty} />
      </div>
    );
  if (state === "failed")
    return (
      <div data-page-state="failed">
        <ErrorState error={input.error} illustration="error" onRetry={onRetry} />
      </div>
    );
  if (state === "noAccess")
    return (
      <div data-page-state="noAccess">
        <StatePage
          body={t("pageState.noAccess.body")}
          className={className}
          illustration="primer-biometric"
          title={t("pageState.noAccess.title")}
        />
      </div>
    );
  return (
    <div data-page-state="offline">
      <StatePage
        actions={
          onRetry ? (
            <Button size="sm" variant="secondary" onPress={onRetry}>
              {t("console.state.retry")}
            </Button>
          ) : undefined
        }
        body={t("pageState.offline.body")}
        className={className}
        illustration="error"
        title={t("pageState.offline.title")}
      />
    </div>
  );
}
