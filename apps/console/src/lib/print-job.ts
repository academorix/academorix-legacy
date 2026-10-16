import { useSyncExternalStore } from "react";

/*
 * Printed documents (backlog 3D.8): payment receipts, invoices, visitor badges, athlete badges,
 * pickup slips and Coach Studio boards. A screen calls `printDocument(doc)` with plain data; `PrintHost`
 * (components/platform/print) mounts the document in the page's print root, waits until it has
 * laid out, and opens the print dialog — the OS one in the desktop app, the browser's elsewhere
 * ("Save as PDF" is in both). The data carries no labels: the host words the document in the
 * language of the console, so the same job is right in English, Arabic (RTL) and Russian.
 *
 * Kept free of components and `@/` aliases so `scripts/print-job.test.mjs` can run it.
 */

/** Integer minor units + ISO currency, as everywhere (`formatMoney` shows it). */
export interface PrintMoney {
  amountMinor: number;
  currency: string;
}

export type ManualMethod = "cash" | "transfer";

/** What was received against an invoice. The server issues no receipt number: the invoice's is used. */
export interface ReceiptDoc {
  kind: "receipt";
  invoiceNumber: string;
  /** ISO date or timestamp of the payment (or of the invoice's settlement). */
  paidOn: string | null;
  payer: string;
  athlete: string;
  /** The amount this receipt acknowledges (all received so far on the invoice). */
  received: PrintMoney;
  total: PrintMoney;
  balance: PrintMoney;
  /** Known only right after recording a manual payment. */
  method: ManualMethod | null;
  reference: string | null;
}

export interface InvoiceLineDoc {
  description: string;
  quantity: number;
  total: PrintMoney;
}

export interface InvoiceDoc {
  kind: "invoice";
  number: string;
  status: string;
  issuedOn: string;
  dueOn: string;
  payer: string;
  athlete: string;
  lines: readonly InvoiceLineDoc[];
  discount: PrintMoney;
  tax: PrintMoney;
  total: PrintMoney;
  amountDue: PrintMoney;
  paidOn: string | null;
}

/** A visitor's badge: who, whom they came for, where they may go, since when. */
export interface BadgeDoc {
  kind: "badge";
  name: string;
  company: string | null;
  purpose: string;
  host: string;
  area: string;
  /** The badge number (V-014). */
  badge: string;
  inAt: string;
  /** A visitor going where children are needs a staff escort. */
  escortRequired: boolean;
  escortName: string | null;
}

/**
 * An athlete's badge: name, a short line (team), the display id and a QR of the display id: what the
 * front-desk check-in station's scanner reads. The QR is drawn on the device (`qrDataUrl`), nothing is
 * stored or uploaded; no pickup code, photo or medical detail goes on it.
 */
export interface AthleteBadgeDoc {
  kind: "athleteBadge";
  name: string;
  /** A short line under the name (the team); empty when there is none. */
  detail: string;
  displayId: string;
  qrDataUrl: string;
}

/**
 * The desk's record of a released pickup. No pickup code, photo or medical detail ever goes on
 * paper: the slip says who collected whom, when, and who checked.
 */
export interface PickupSlipDoc {
  kind: "pickup";
  athlete: string;
  collector: string;
  relationship: string | null;
  session: string | null;
  at: string;
  verifiedBy: string;
}

export interface BoardDoc {
  kind: "board";
  dataUrl: string;
  title: string;
  lines: readonly string[];
}

export type PrintDoc =
  | ReceiptDoc
  | InvoiceDoc
  | BadgeDoc
  | AthleteBadgeDoc
  | PickupSlipDoc
  | BoardDoc;
export type PrintKind = PrintDoc["kind"];

/**
 * Paper per document: the CSS `@page` size and margin (spec 059 design: an 80 mm receipt, an A4
 * invoice, an 86 × 54 mm badge card). It is the dialog's default; the person can pick another
 * paper in the OS print dialog, and the layouts reflow.
 */
export const PAGE: Record<PrintKind, { size: string; margin: string }> = {
  receipt: { size: "80mm 200mm", margin: "4mm" },
  invoice: { size: "A4", margin: "14mm" },
  badge: { size: "86mm 54mm", margin: "2mm" },
  athleteBadge: { size: "86mm 54mm", margin: "2mm" },
  pickup: { size: "A5", margin: "12mm" },
  board: { size: "A4 landscape", margin: "12mm" },
};

export const pageRule = (kind: PrintKind): string =>
  `@page { size: ${PAGE[kind].size}; margin: ${PAGE[kind].margin}; }`;

/** A file-safe fragment: the print dialog suggests the document's title as the PDF's name. */
const slug = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\-_ ]+/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);

/** The title the window carries while the document prints (and so the suggested PDF name). */
export function printTitle(doc: PrintDoc): string {
  switch (doc.kind) {
    case "receipt":
      return `receipt-${slug(doc.invoiceNumber) || "payment"}`;
    case "invoice":
      return `invoice-${slug(doc.number) || "invoice"}`;
    case "badge":
      return `visitor-badge-${slug(doc.badge) || "visitor"}`;
    case "athleteBadge":
      return `badge-${slug(doc.displayId) || "athlete"}`;
    case "pickup":
      return "pickup-slip";
    case "board":
      return slug(doc.title) || "board";
  }
}

export interface PrintJob {
  /** Changes with every request, so asking again prints again. */
  id: number;
  doc: PrintDoc;
  /** ISO time of the request: the "Printed …" line on the paper. */
  at: string;
}

let job: PrintJob | null = null;
let sequence = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Queue a document for printing; the mounted `PrintHost` does the rest. */
export function printDocument(doc: PrintDoc): void {
  sequence += 1;
  job = { id: sequence, doc, at: new Date().toISOString() };
  emit();
}

/** Drop the document (after printing; personal data does not linger in the page). */
export function clearPrintJob(id?: number): void {
  if (!job || (id !== undefined && job.id !== id)) return;
  job = null;
  emit();
}

export const getPrintJob = (): PrintJob | null => job;

export function subscribePrintJob(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function usePrintJob(): PrintJob | null {
  return useSyncExternalStore(subscribePrintJob, getPrintJob, () => null);
}
