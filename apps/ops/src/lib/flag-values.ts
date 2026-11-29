/*
 * What the flags screen says about a flag's value. The rules themselves are the shared
 * catalogue's (`@academorix/api` `FlagDefinition.format`, enforced by the server in config);
 * the screen passes the catalogue in, so this file stays free of imports and nothing is decided
 * here.
 */

/** The shape of a text flag's value, as the catalogue declares it. */
export type FlagFormatLike =
  | { kind: "pattern"; example: string; allowEmpty?: boolean }
  | { kind: "integer"; min: number; max: number }
  | { kind: "enum"; values: readonly string[] }
  | { kind: "domains"; max: number }
  | { kind: "list"; example: string; max: number }
  | { kind: "json-map"; example: string; max: number };

export type FlagHintKey =
  | "ops.flags.format.id"
  | "ops.flags.format.idOrEmpty"
  | "ops.flags.format.integer"
  | "ops.flags.format.enum"
  | "ops.flags.format.domains"
  | "ops.flags.format.list"
  | "ops.flags.format.json";

/** The hint under the value field of a text flag that is really a value. */
export function flagFormatHint(
  format: FlagFormatLike | undefined,
): { key: FlagHintKey; values: Record<string, string | number> } | null {
  if (!format) return null;
  switch (format.kind) {
    case "pattern":
      return {
        key: format.allowEmpty ? "ops.flags.format.idOrEmpty" : "ops.flags.format.id",
        values: { example: format.example },
      };
    case "integer":
      return { key: "ops.flags.format.integer", values: { min: format.min, max: format.max } };
    case "enum":
      return { key: "ops.flags.format.enum", values: { list: format.values.join(", ") } };
    case "domains":
      return { key: "ops.flags.format.domains", values: { max: format.max } };
    case "list":
      return {
        key: "ops.flags.format.list",
        values: { example: format.example, max: format.max },
      };
    case "json-map":
      return {
        key: "ops.flags.format.json",
        values: { example: format.example, max: format.max },
      };
  }
}

/** The flags that may be set for one account, as picker options (catalogue order). */
export function userOverridableKeys(
  catalogue: Readonly<Record<string, { label: string; type: string; userOverridable: boolean }>>,
): { id: string; label: string }[] {
  return Object.entries(catalogue)
    .filter(([, d]) => d.userOverridable && d.type === "boolean")
    .map(([id, d]) => ({ id, label: d.label }));
}
