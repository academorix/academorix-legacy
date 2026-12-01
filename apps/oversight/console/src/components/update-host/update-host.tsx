import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { updateOfferedOn } from "@/functions/pwa.function";
import { pendingUpdate, subscribeUpdate } from "@/functions/update-ready.function";

/*
 * Says once that a new build is ready (`lib/update-ready.ts`, announced by `lib/pwa.ts` when a new worker waits
 * while an older one controls the page) and offers Reload, which is the only thing that ever reloads the page
 * for an update. Never inside the inspector's app, where a visit may be under way (`updateOfferedOn`): the
 * notice comes when the person is on another page. Mounted once beside `FailureHost`, outside the router, so
 * the router is passed in for the address.
 */

interface WatchedRouter {
  state: { location: { pathname: string } };
  subscribe(listener: (state: { location: { pathname: string } }) => void): () => void;
}

export function UpdateHost({ router }: { router: WatchedRouter }) {
  const { t } = useI18n();
  const apply = useSyncExternalStore(subscribeUpdate, pendingUpdate, () => null);
  const [pathname, setPathname] = useState(router.state.location.pathname);
  useEffect(() => router.subscribe((state) => setPathname(state.location.pathname)), [router]);
  const said = useRef(false);

  useEffect(() => {
    if (!apply || said.current || !updateOfferedOn(pathname)) return;
    said.current = true;
    notify.action(
      t("oversight.update.ready"),
      { label: t("oversight.update.reload"), onPress: apply },
      t("oversight.update.body"),
    );
  }, [apply, pathname, t]);
  return null;
}
