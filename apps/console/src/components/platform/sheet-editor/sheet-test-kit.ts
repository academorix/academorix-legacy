import { createSheet } from "./sheet-model";
import type { SheetColumn, SheetRow, SheetState } from "./sheet-types";

/* A small sheet for the sheet editor's tests: kit prices of a few items. Not used by the app. */

export const COLUMNS: readonly SheetColumn[] = [
  { id: "name", kind: "readonly", label: "Item" }, // i18n-ignore: test fixture words
  { id: "price", kind: "money", label: "Price", required: true, min: 0 }, // i18n-ignore: test fixture words
  { id: "stock", kind: "number", label: "Stock", integer: true, min: 0 }, // i18n-ignore: test fixture words
  {
    id: "size",
    kind: "picker",
    label: "Size", // i18n-ignore: test fixture words
    options: [
      { id: "s", label: "Small" }, // i18n-ignore: test fixture words
      { id: "m", label: "Medium" }, // i18n-ignore: test fixture words
    ],
  },
  { id: "active", kind: "switch", label: "On sale" }, // i18n-ignore: test fixture words
  { id: "since", kind: "date", label: "Since" }, // i18n-ignore: test fixture words
  { id: "note", kind: "text", label: "Note" }, // i18n-ignore: test fixture words
  { id: "iban", kind: "masked", label: "IBAN" }, // i18n-ignore: test fixture words
];

export const ROWS: readonly SheetRow[] = [
  {
    id: "a",
    version: 1,
    values: {
      name: "Shirt",
      price: 2500,
      stock: 10,
      size: "s",
      active: true,
      since: "2026-01-01",
      note: "",
      iban: "AE07 •••• 3456",
    },
  },
  {
    id: "b",
    version: 4,
    values: {
      name: "Shorts",
      price: 1800,
      stock: 4,
      size: "m",
      active: false,
      since: null,
      note: "old",
      iban: "AE07 •••• 1111",
    },
  },
  {
    id: "c",
    version: 2,
    locked: true,
    values: {
      name: "Socks",
      price: 900,
      stock: 0,
      size: null,
      active: true,
      since: null,
      note: "",
      iban: "",
    },
  },
];

export const fresh = (): SheetState => createSheet(COLUMNS, ROWS).sheet;
export const col = (id: string) => COLUMNS.findIndex((c) => c.id === id);
