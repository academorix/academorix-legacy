import { Button } from "@heroui/react";
import { useSyncExternalStore } from "react";

import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import type { MissingPlace } from "./publish-model.ts";
import type { RefusalAction } from "./publish-refusal.ts";

/*
 * What a Publish left behind that must stay on screen (canvas EditorPublish "Half published"):
 * the brand went live and the website did not. A toast is gone before anyone reads it, so the
 * reason stays as a page-level notice under the editor's top bar until the next publish or until
 * it is dismissed, with the way to what needs fixing when the server named a section.
 *
 * Plain module state, so the Publish dialog sets it and the editor's notice area reads it without
 * new props on either: the editor mounts `<PublishResultNotice />` once (beside its status
 * notices) and passes `onGoToSection` to select the section the reason names.
 */

export interface PublishHalf {
  /** The server's reason the website was not published (English detail, shown as given). */
  siteError: string;
  /** The section the reason names (`pages[i].sections[j]` resolved by the dialog), if any. */
  sectionId: string | null;
  /** Its name in words ("Call to action"), for the button. */
  sectionName: string | null;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let current: PublishHalf | null = null;

const emit = () => {
  for (const l of listeners) l();
};

export function setPublishHalf(v: PublishHalf | null): void {
  current = v;
  emit();
}

const store = {
  subscribe: (l: Listener) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  get: () => current,
};

export const usePublishHalf = (): PublishHalf | null =>
  useSyncExternalStore(store.subscribe, store.get, store.get);

/**
 * A publish (or schedule) the server refused before anything changed: the plain sentence (never the
 * server's text), how many more things it listed, and where to go to fix it. It stays under the top
 * bar until the next publish or until dismissed, like the half result.
 */
export interface PublishRefused {
  sentence: string;
  more: number;
  action: RefusalAction;
  /** The place's name in words, for the "Go to" button. */
  placeName: string | null;
}

let refused: PublishRefused | null = null;

export function setPublishRefused(v: PublishRefused | null): void {
  refused = v;
  emit();
}

const refusedStore = {
  subscribe: store.subscribe,
  get: () => refused,
};

export const usePublishRefused = (): PublishRefused | null =>
  useSyncExternalStore(refusedStore.subscribe, refusedStore.get, refusedStore.get);

/** The section a publish problem names (`pages[0].sections[3]…`), by position in `doc`. */
export function sectionAt(
  doc: { pages: { sections: { id: string }[] }[] },
  problem: string,
): string | null {
  const m = /pages\[(\d+)\]\.sections\[(\d+)\]/.exec(problem);
  if (!m) return null;
  return doc.pages[Number(m[1])]?.sections[Number(m[2])]?.id ?? null;
}

export function PublishResultNotice({
  onGoToSection,
  onGoToPlace,
  onOpenPolicies,
  onOpenSettings,
}: {
  onGoToSection?: (sectionId: string) => void;
  /** Open the place a refusal names (a section, a page or a part of the frame). */
  onGoToPlace?: (place: MissingPlace) => void;
  onOpenPolicies?: () => void;
  onOpenSettings?: () => void;
}) {
  const t = useT();
  const half = usePublishHalf();
  const no = usePublishRefused();
  if (no) {
    const go =
      no.action?.type === "place" && onGoToPlace
        ? {
            label: t("console.website.publish.half.goTo", { name: no.placeName ?? "" }),
            run: () => onGoToPlace((no.action as { place: MissingPlace }).place),
          }
        : no.action?.type === "policies" && onOpenPolicies
          ? { label: t("console.website.publish.refusal.openPolicies"), run: onOpenPolicies }
          : no.action?.type === "beta" && onOpenSettings
            ? { label: t("console.website.publish.refusal.openSettings"), run: onOpenSettings }
            : null;
    return (
      <Notice
        actions={
          go ? (
            <Button size="sm" variant="secondary" onPress={go.run}>
              {go.label}
            </Button>
          ) : null
        }
        dismissLabel={t("console.website.conflict.dismiss")}
        kind="danger"
        layout="banner"
        title={no.sentence}
        onDismiss={() => setPublishRefused(null)}
      >
        {no.more > 0 ? t("console.website.publish.refusal.more", { count: no.more }) : null}
      </Notice>
    );
  }
  if (!half) return null;
  return (
    <Notice
      actions={
        half.sectionId && half.sectionName && onGoToSection ? (
          <Button size="sm" variant="secondary" onPress={() => onGoToSection(half.sectionId!)}>
            {t("console.website.publish.half.goTo", { name: half.sectionName })}
          </Button>
        ) : null
      }
      dismissLabel={t("console.website.conflict.dismiss")}
      kind="danger"
      layout="banner"
      title={t("console.website.publish.siteFailedBrandDone", { error: half.siteError })}
      onDismiss={() => setPublishHalf(null)}
    >
      {t("console.website.publish.half.body")}
    </Notice>
  );
}
