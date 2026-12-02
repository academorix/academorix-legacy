"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { StartLists } from "@/src/functions/start-lists";

const SearchStart = createContext<StartLists | null>(null);

/**
 * The search dialog's lists for when nothing is typed ("Start here by role", "Popular"), read on
 * the server (lib/start-lists.ts) and handed down to the dialog, which Fumadocs' RootProvider
 * draws (its dialog options take only Fumadocs' own fields).
 */
export function SearchStartProvider({
  value,
  children,
}: {
  value: StartLists;
  children: ReactNode;
}) {
  return <SearchStart value={value}>{children}</SearchStart>;
}

export function useSearchStart(): StartLists | null {
  return useContext(SearchStart);
}
