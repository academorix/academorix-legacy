import { Button } from "@heroui/react";
import { useSyncExternalStore } from "react";

import { Notice } from "@/components/platform";
import { useT } from "@/lib/i18n";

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
}: {
  onGoToSection?: (sectionId: string) => void;
}) {
  const t = useT();
  const half = usePublishHalf();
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
