import type { RecordType } from "@academorix/domain";

/*
 * Where each record type opens in the console. List pages open the record's drawer from
 * `?open=<public id>`; records with their own page link to it. Used by `/r/<display id>`,
 * scanned QR codes and ⌘K.
 */
const HREF: Record<RecordType, (id: string) => string> = {
  athlete: (id) => `/people/athletes/${id}`,
  team: (id) => `/teams?open=${id}`,
  session: (id) => `/schedule/calendar?open=${id}`,
  document: (id) => `/people/documents?open=${id}`,
  invoice: (id) => `/finance/invoices?open=${id}`,
  order: (id) => `/commerce/orders/${id}`,
  staff: (id) => `/people/staff?open=${id}`,
  season: (id) => `/academy/seasons/${id}`,
  board: (id) => `/studio/boards/${id}`,
  // Families opens the guardian's household, then Guardian 360 over it (12.28).
  guardian: (id) => `/people/guardians?open=${id}`,
};

export const recordHref = (type: RecordType, publicId: string) =>
  HREF[type](encodeURIComponent(publicId));

/** The shareable link of a record: its display id, resolved when opened. */
export const recordLink = (displayId: string) => `${window.location.origin}/r/${displayId}`;
