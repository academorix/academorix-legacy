import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect } from "react";

import { asksForStepUp, stepUpWhyOf, type StepUpWhy } from "@/src/functions/step-up.function";

/*
 * The step-up's one listener (M3, ACA-1331): any read or write of the app refused for a fresh proof
 * (or for the authority's second factor) opens the step-up sheet (`src/app/step-up.tsx`), so no screen
 * has to. The sheet takes the code and asks the person to do it again; the refused call is never
 * replayed behind their back.
 */

/** Whether the sheet is open (or on its way): a second refusal does not push a second sheet. */
let sheetOpen = false;

/** The sheet says it is open while it is mounted. */
export function markStepUpSheet(open: boolean): void {
  sheetOpen = open;
}

/** Opens the sheet for a reason, unless it is already open. */
export function useOpenStepUp() {
  const router = useRouter();
  return useCallback(
    (why: StepUpWhy) => {
      if (sheetOpen) return;
      sheetOpen = true;
      router.push({ pathname: "/step-up", params: { why } });
    },
    [router],
  );
}

/** Mounted once beside the root stack. */
export function StepUpHost() {
  const qc = useQueryClient();
  const open = useOpenStepUp();
  useEffect(() => {
    const check = (error: unknown) => {
      if (asksForStepUp(error)) open(stepUpWhyOf(error));
    };
    const offReads = qc.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    const offWrites = qc.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") check(event.action.error);
    });
    return () => {
      offReads();
      offWrites();
    };
  }, [qc, open]);
  return null;
}
