"use client";

import { useEffect, useState } from "react";

import { OpenInApp } from "@/src/components/land/sections/flows/open-in-app";
import { takeFragmentToken } from "@/src/functions/fragment-token.function";

/** A family invite token's shape (services/academorix/people/src/modules/family_invites/actions/invites.action.ts). */
const TOKEN = /^[A-Za-z0-9_-]{8,256}$/;

/**
 * The app button of `/join#token=…` (ACA-2952: the family invite's token in the FRAGMENT, behind the
 * server flag `identity.appLinksInFragment`). The server never sees the token: it is read here, taken
 * out of the address bar and handed to the app in the same fragment form (`academorix://join#token=…`).
 * A friend's referral code (`?ref=`) is not a credential and stays a query value.
 */
export function JoinOpen({
  refCode,
  open,
  opening,
  stillHere,
  missing,
}: {
  refCode: string | null;
  open: string;
  opening: string;
  stillHere: string;
  missing: string;
}) {
  const [href, setHref] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const found = takeFragmentToken();
    if (!found || !TOKEN.test(found)) return setHref(null);
    const frag = new URLSearchParams({ token: found });
    if (refCode) frag.set("ref", refCode);
    setHref(`academorix://join#${frag.toString()}`);
  }, [refCode]);
  if (href === undefined) return null;
  if (href === null) return <p className="ld-fine text-muted">{missing}</p>;
  return (
    <OpenInApp href={href} opening={opening} stillHere={stillHere}>
      {open}
    </OpenInApp>
  );
}
