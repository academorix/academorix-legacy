"use client";

import { useMemo } from "react";

import { uiT, type Tx } from "@/lib/marketing/ui-copy";

import { useSiteCopy } from "./site-copy";

/** `tx("English")` in the page's language (code-owned UI copy, `lib/marketing/ui-copy`). */
export function useTx(): Tx {
  const { locale } = useSiteCopy();
  return useMemo(() => uiT(locale), [locale]);
}
