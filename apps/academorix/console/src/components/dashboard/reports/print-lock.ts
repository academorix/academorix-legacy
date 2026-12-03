/**
 * @file print-lock.ts
 * @description Purpose: keeps the browser's own print (Ctrl+P, the menu) from skipping the reason
 * step (ACA-3228, board ReportView). While a report or a term review that names people is on screen
 * and the flag `reports.exportGuard` is on, the page is locked for print: `PrintStyles` prints a
 * short line in place of the report. The Print button unlocks it for one print, after the server
 * recorded it with its reason (`useRecordReportPrint`, or the term review's PDF export).
 * Boundary: presentation; the server keeps the record and the reason. A screen the member can see
 * can still be photographed: this closes the one-key path, not every path.
 * Governing contract: Linear ACA-3228; ./kit.tsx (`PrintStyles`, `ExportButtons`).
 */
import { useEffect } from "react";

/** The attribute on `<html>` that `PrintStyles` reads. */
export const PRINT_LOCK_ATTRIBUTE = "data-report-print-locked";

/** How many mounted views hold the lock (the attribute stays while one does). */
let holders = 0;

const root = () => document.documentElement;

/** Holds the lock until the returned release is called (once; a second call does nothing). */
export function holdPrintLock(): () => void {
  holders += 1;
  root().setAttribute(PRINT_LOCK_ATTRIBUTE, "");
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holders = Math.max(0, holders - 1);
    if (holders === 0) root().removeAttribute(PRINT_LOCK_ATTRIBUTE);
  };
}

/** Locks print while `locked` and the component is mounted. */
export function usePrintLock(locked: boolean): void {
  useEffect(() => (locked ? holdPrintLock() : undefined), [locked]);
}

/**
 * Opens the print window once with the lock lifted (after the server recorded the print), and puts
 * the lock back when the window closes, while a view still holds it.
 */
export function printOnce(): void {
  if (holders === 0) {
    window.print();
    return;
  }
  root().removeAttribute(PRINT_LOCK_ATTRIBUTE);
  const relock = () => {
    window.removeEventListener("afterprint", relock);
    if (holders > 0) root().setAttribute(PRINT_LOCK_ATTRIBUTE, "");
  };
  window.addEventListener("afterprint", relock);
  window.print();
}
