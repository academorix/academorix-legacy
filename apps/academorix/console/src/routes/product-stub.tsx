import { lazy, Suspense, useEffect, useMemo } from "react";
import { useLocation } from "react-router";

import { mayReplace, movedAddress, stubMark, stubTarget } from "@/functions/product-apps.function";

const NotFound = lazy(async () => ({ default: (await import("./planned")).NotFoundRoute }));

/** The tab's own memory of the last stub hop (a per-tab convenience, never needed to render). */
const HOP_KEY = "academorix.product-stub";

const readHop = (): string | null => {
  try {
    return window.sessionStorage.getItem(HOP_KEY);
  } catch {
    return null;
  }
};

const writeHop = (value: string): void => {
  try {
    window.sessionStorage.setItem(HOP_KEY, value);
  } catch {
    // No storage: the stub still works; only its loop guard has nothing to remember.
  }
};

/*
 * A product app's address reached through the console's own router (ADR 0079 decisions 4 and 5): a link the console
 * drew (the nav entry, ⌘K, the notification inbox, help), the sign-in's return, or a bookmark of an old address
 * (`/academy/facilities/venue-bench`, `/academy/facilities/venues/:id/edit`). The product is another build, so the
 * answer is a full-document load, never a client-side navigation. Where nothing forwards the address to the product
 * the console would answer it again; the stub then says the page is not found instead of reloading for ever.
 */
export function ProductStub() {
  const { pathname, search, hash } = useLocation();
  const target = stubTarget(pathname, search, hash);
  // An old address goes to its new home at once: it is not the address the console is serving, so it cannot loop.
  const moved = movedAddress(pathname, search, hash) !== null;
  // Read once per address, before the hop is written: a second answer for the same address is the loop.
  const refused = useMemo(
    () => target !== null && !moved && !mayReplace(readHop(), target, Date.now()),
    [target, moved],
  );

  useEffect(() => {
    if (!target || refused) return;
    writeHop(stubMark(target, Date.now()));
    window.location.replace(target);
  }, [target, refused]);

  if (target && !refused) return null;
  return (
    <Suspense fallback={null}>
      <NotFound />
    </Suspense>
  );
}
