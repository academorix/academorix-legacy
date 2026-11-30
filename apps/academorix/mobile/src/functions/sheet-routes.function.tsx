import { Stack } from "expo-router";

import { sheetOptions, type SheetRow } from "@/src/functions/sheet-routes-model.function";

/**
 * Form-sheet routes from a table, one row per sheet (rules: src/functions/sheet-routes-model.function.ts). Call it
 * inside the navigator, `{sheetScreens(t, ROWS)}`: a plain function returning keyed `Stack.Screen`
 * elements, so they are direct children as Expo Router needs, exactly as if written inline.
 */
export function sheetScreens<K extends string>(t: (key: K) => string, rows: SheetRow<K>[]) {
  return rows.map((row) => (
    <Stack.Screen key={row[0]} name={row[0]} options={sheetOptions(row, t)} />
  ));
}
