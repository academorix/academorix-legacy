"use client";

import { useEffect, useState } from "react";

import { OpenInApp } from "@/src/components/land/sections/flows/open-in-app";
import { takeFragmentToken } from "@/src/functions/fragment-token.function";

/** A token's shape (Better Auth's magic-link token). */
const TOKEN = /^[\w-]{8,256}$/;

/**
 * The app button of `/auth/magic` (ACA-2952). The link carries the token in the FRAGMENT
 * (`#token=…`, behind the server flag `identity.appLinksInFragment`), which the server never sees:
 * on mount it is read, taken out of the address bar (`history.replaceState`, the router's own state
 * handed back) and put in the app's scheme in the same fragment form. An older link's `?token=` comes
 * from the server (`queryToken`) and keeps the older scheme form an older app reads. The page loads
 * no analytics (a private path, lib/analytics-private-guard.ts), so nothing else reads the address first.
 */
export function MagicLinkOpen({
  queryToken,
  open,
  opening,
  stillHere,
  missing,
}: {
  queryToken: string | null;
  open: string;
  opening: string;
  stillHere: string;
  missing: string;
}) {
  const [href, setHref] = useState<string | null | undefined>(
    queryToken ? `academorix://magic-link?token=${encodeURIComponent(queryToken)}` : undefined,
  );
  useEffect(() => {
    const found = takeFragmentToken();
    if (found && TOKEN.test(found))
      setHref(`academorix://magic-link#${new URLSearchParams({ token: found }).toString()}`);
    else if (!queryToken) setHref(null);
  }, [queryToken]);
  if (href === undefined) return null;
  if (href === null) return <p className="ld-fine text-muted">{missing}</p>;
  return (
    <OpenInApp href={href} opening={opening} stillHere={stillHere}>
      {open}
    </OpenInApp>
  );
}
