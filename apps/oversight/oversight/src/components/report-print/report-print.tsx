import { useEffect, useRef } from "react";

import { useMode } from "@/components/brand/brand";

/*
 * Printing a report (the same way as the minister's report): paper is light, so a dark screen
 * switches to light for the print and back when the dialogue is done. Only the copy made for paper
 * prints (`.print-only` in styles.css). The caller records the export first.
 */
export function useReportPrint(): () => void {
  const { mode, setMode } = useMode();
  const restore = useRef<(() => void) | null>(null);

  // Leaving the page while the dialogue is open puts the theme back.
  useEffect(() => () => restore.current?.(), []);

  return () => {
    const wasDark = mode === "dark";
    const back = () => {
      window.removeEventListener("afterprint", back);
      restore.current = null;
      if (wasDark) setMode("dark");
    };
    restore.current = back;
    window.addEventListener("afterprint", back);
    if (wasDark) setMode("light");
    // The theme is applied after the next paint; the dialogue opens once it has settled.
    window.setTimeout(() => window.print(), wasDark ? 450 : 0);
  };
}
