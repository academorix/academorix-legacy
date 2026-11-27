"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/*
 * Moving on after a details post. With script, the action answers the next address and the client
 * navigates to it (a redirect() inside a server action renders its target inline, and that render
 * skips the next.config rewrites, so an academy page answered "Page not found"). Without script the
 * plain form post is answered with a 303 redirect (the action does that when `js` is absent).
 */

/** The form's fields for a post made by script: tells the action to answer the address, not redirect. */
export function scripted(el: HTMLFormElement): FormData {
  const fd = new FormData(el);
  fd.set("js", "1");
  return fd;
}

/** Navigates to the address the action answered (once per answer). */
export function useMoveOn(next: string | null) {
  const router = useRouter();
  useEffect(() => {
    if (next) router.push(next);
  }, [next, router]);
}
