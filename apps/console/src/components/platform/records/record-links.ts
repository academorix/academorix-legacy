import type { RecordType } from "@academorix/domain";

/*
 * Where each record type opens in the console. List pages open the record's drawer from
 * `?open=<public id>`; records with their own page link to it. Used by `/r/<display id>`,
 * scanned QR codes and ⌘K.
 */
const HREF: Record<RecordType, (id: string) => string> = {
  athlete: (id) => `/athletes/${id}`,
  team: (id) => `/teams?open=${id}`,
  session: (id) => `/schedule?open=${id}`,
  document: (id) => `/documents?open=${id}`,
  invoice: (id) => `/finance?open=${id}`,
  order: (id) => `/orders/${id}`,
  staff: (id) => `/staff?open=${id}`,
  season: (id) => `/seasons/${id}`,
};

export const recordHref = (type: RecordType, publicId: string) =>
  HREF[type](encodeURIComponent(publicId));

/** The shareable link of a record: its display id, resolved when opened. */
export const recordLink = (displayId: string) => `${window.location.origin}/r/${displayId}`;
