/*
 * JSON Schemas for every call of the contract, derived from the TypeScript types in
 * `src/contracts/` with the compiler API (checker based, no extra dependency). It reads the
 * `OversightCallSet` interface: for each method, its input (the first parameter) and its output
 * (the awaited return type), and everything they reach.
 *
 * Rules of the mapping:
 * - an interface, a type alias or an instantiation of a generic one (`Page<InspectionRow>`) that
 *   is declared in the package becomes a named entry of `$defs` and is referred to by `$ref`;
 *   anything else (a type literal, a lib utility type such as `Partial<Record<K, V>>`) is
 *   written inline from what the checker resolved;
 * - unions are `anyOf` (a union of literals is an `enum`, `T | null` allows `null`, `undefined`
 *   is dropped: absence is "not required"); intersections are merged into one object; a branded
 *   string (`string & { __brand }`) is a string; `LocalizedText` is an object with a required
 *   `en` and any other language as a string; `Record<string, V>` is `additionalProperties`;
 * - the schemas are JSON Schema 2020-12 and valid inside OpenAPI 3.1.
 *
 * Nothing here runs at request time: `gen-spec.ts` writes the result to files and the drift test
 * compares them with what this module produces now.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export type JsonSchema = { [key: string]: unknown };

/** What the generator knows about one call. */
export interface MethodSchemas {
  /** Declaration order in `OversightCallSet`. */
  name: string;
  /** The JSDoc of the call, as written. */
  doc: string;
  deprecated: boolean;
  /** `true` when the call's input is optional (`getWall()` still works). */
  inputOptional: boolean;
  /** `true` when the call answers nothing (`void`): HTTP 204. */
  outputVoid: boolean;
  /** `null` when the call takes no input. */
  input: JsonSchema | null;
  /** The input's properties when it is a single object type; `null` for a union or no input. */
  inputProps: Record<string, { schema: JsonSchema; required: boolean }> | null;
  output: JsonSchema;
}

export interface GeneratedSchemas {
  $defs: Record<string, JsonSchema>;
  methods: MethodSchemas[];
  /** Types the mapping met that it could only approximate (lib classes), for the generator's log. */
  notes: string[];
}

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function createProgram(): ts.Program {
  const configPath = resolve(PACKAGE_ROOT, "tsconfig.json");
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, PACKAGE_ROOT);
  return ts.createProgram({
    rootNames: [resolve(PACKAGE_ROOT, "src/contracts/api.ts")],
    options: { ...parsed.options, noEmit: true },
  });
}

const isLibFile = (file: ts.SourceFile) =>
  file.hasNoDefaultLib || /[\\/]node_modules[\\/]/.test(file.fileName);

const sanitize = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");

export function generateSchemas(): GeneratedSchemas {
  const program = createProgram();
  const checker = program.getTypeChecker();
  const apiFile = program.getSourceFile(resolve(PACKAGE_ROOT, "src/contracts/api.ts"));
  if (!apiFile) throw new Error("src/contracts/api.ts is not part of the program");

  const defs: Record<string, JsonSchema> = {};
  const notes = new Set<string>();
  /** type id -> def name, so a named type is described once and cycles end. */
  const named = new Map<ts.Type, string>();
  /** def name -> declaring symbol, to tell two different types of the same name apart. */
  const owners = new Map<string, ts.Symbol>();

  const typeId = (t: ts.Type) => t;

  /** The package-declared symbol that names a type, with its type arguments, or null. */
  function nameOf(t: ts.Type): { symbol: ts.Symbol; args: readonly ts.Type[] } | null {
    const alias = t.aliasSymbol;
    if (alias && isOwn(alias)) return { symbol: alias, args: t.aliasTypeArguments ?? [] };
    const sym = t.getSymbol();
    if (sym && t.flags & ts.TypeFlags.Object && isOwn(sym)) {
      const refInner = t as ts.TypeReference;
      const isRef = (refInner.objectFlags & ts.ObjectFlags.Reference) !== 0;
      const interfaceLike = (sym.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.Class)) !== 0;
      if (interfaceLike)
        return { symbol: sym, args: isRef ? checker.getTypeArguments(refInner) : [] };
    }
    return null;
  }

  function isOwn(sym: ts.Symbol): boolean {
    const decl = sym.declarations?.[0];
    if (!decl) return false;
    const file = decl.getSourceFile();
    if (isLibFile(file)) return false;
    // A type literal's symbol is `__type`: it is anonymous, written inline.
    return sym.name !== "__type" && sym.name !== "__object";
  }

  function defName(symbol: ts.Symbol, args: readonly ts.Type[]): string {
    let base = sanitize(symbol.name);
    if (args.length) base += "_" + args.map(argLabel).join("_");
    return base;
  }

  function argLabel(t: ts.Type): string {
    const n = nameOf(t);
    if (n) return defName(n.symbol, n.args);
    if (t.isStringLiteral()) return sanitize(t.value);
    return sanitize(checker.typeToString(t));
  }

  function ref(name: string): JsonSchema {
    return { $ref: `#/$defs/${name}` };
  }

  function docOf(symbol: ts.Symbol | undefined): string | undefined {
    if (!symbol) return undefined;
    const text = ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim();
    return text || undefined;
  }

  function schemaOf(t: ts.Type): JsonSchema {
    const f = t.flags;
    if (f & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
    if (f & ts.TypeFlags.Never) return { not: {} };
    if (f & ts.TypeFlags.StringLike && !(f & ts.TypeFlags.StringLiteral)) return { type: "string" };
    if (f & ts.TypeFlags.StringLiteral) return { const: (t as ts.StringLiteralType).value };
    if (f & ts.TypeFlags.NumberLiteral) return { const: (t as ts.NumberLiteralType).value };
    if (f & ts.TypeFlags.NumberLike) return { type: "number" };
    if (f & ts.TypeFlags.BigIntLike) return { type: "integer" };
    if (f & ts.TypeFlags.BooleanLiteral) return { const: checker.typeToString(t) === "true" };
    if (f & ts.TypeFlags.Boolean) return { type: "boolean" };
    if (f & ts.TypeFlags.Null) return { type: "null" };
    if (f & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return {};
    if (f & ts.TypeFlags.TemplateLiteral) return { type: "string" };

    const name = nameOf(t);
    if (name) return namedSchema(t, name.symbol, name.args);
    return structuralSchema(t);
  }

  function namedSchema(t: ts.Type, symbol: ts.Symbol, args: readonly ts.Type[]): JsonSchema {
    const known = named.get(typeId(t));
    if (known) return ref(known);
    let name = defName(symbol, args);
    const owner = owners.get(name);
    if (owner && owner !== symbol) {
      // Two different declarations of one name: keep both, the second gets its file's name.
      const file = symbol.declarations?.[0]?.getSourceFile().fileName ?? "";
      const tag = sanitize(file.replace(/^.*[\\/]contracts[\\/]/, "").replace(/\.ts$/, ""));
      name = `${name}_${tag}`;
    }
    // A union of several instantiations may reach the same name by two type objects.
    owners.set(name, symbol);
    named.set(typeId(t), name);
    defs[name] = {}; // reserve: a recursive reference finds the name
    const body = structuralSchema(t);
    const description = docOf(symbol);
    defs[name] = description && !("description" in body) ? { ...body, description } : body;
    return ref(name);
  }

  function structuralSchema(t: ts.Type): JsonSchema {
    if (t.isUnion()) return unionSchema(t);
    if (t.isIntersection()) return intersectionSchema(t);
    if (checker.isArrayType(t)) {
      const [item] = checker.getTypeArguments(t as ts.TypeReference);
      return { type: "array", items: item ? schemaOf(item) : {} };
    }
    if (checker.isTupleType(t)) {
      const items = checker.getTypeArguments(t as ts.TypeReference).map(schemaOf);
      return {
        type: "array",
        prefixItems: items,
        items: false,
        minItems: items.length,
        maxItems: items.length,
      };
    }
    if (t.flags & ts.TypeFlags.Object || t.flags & ts.TypeFlags.NonPrimitive) {
      const sym = t.getSymbol();
      if (sym && sym.declarations?.some((d) => isLibFile(d.getSourceFile()))) {
        const lib = sym.name;
        if (lib === "Date") return { type: "string", format: "date-time" };
        if (/^(Uint8Array|ArrayBuffer|Blob|File|Buffer)$/.test(lib))
          return { type: "string", format: "binary" };
        if (lib === "Promise") {
          const [inner] = checker.getTypeArguments(t as ts.TypeReference);
          return inner ? schemaOf(inner) : {};
        }
      }
      return objectSchema(t);
    }
    return {};
  }

  function unionSchema(t: ts.UnionType): JsonSchema {
    const members = t.types.filter(
      (m) => !(m.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)),
    );
    // `boolean` is `true | false` to the checker.
    const nonBool = members.filter((m) => !(m.flags & ts.TypeFlags.BooleanLiteral));
    const hasBool = members.length !== nonBool.length;
    const hasNull = nonBool.some((m) => m.flags & ts.TypeFlags.Null);
    const rest = nonBool.filter((m) => !(m.flags & ts.TypeFlags.Null));
    const parts: JsonSchema[] = [];
    const consts: (string | number)[] = [];
    for (const m of rest) {
      if (m.flags & ts.TypeFlags.StringLiteral) consts.push((m as ts.StringLiteralType).value);
      else if (m.flags & ts.TypeFlags.NumberLiteral) consts.push((m as ts.NumberLiteralType).value);
      else parts.push(schemaOf(m));
    }
    if (hasBool) parts.push({ type: "boolean" });
    if (consts.length) {
      const strings = consts.filter((c): c is string => typeof c === "string");
      const numbers = consts.filter((c): c is number => typeof c === "number");
      if (strings.length) parts.unshift({ type: "string", enum: strings });
      if (numbers.length) parts.unshift({ type: "number", enum: numbers });
    }
    if (hasNull) parts.push({ type: "null" });
    if (parts.length === 0) return {};
    if (parts.length === 1) return parts[0]!;
    // `{ type: X }` and `{ type: "null" }` fold into one type list.
    return { anyOf: parts };
  }

  function intersectionSchema(t: ts.IntersectionType): JsonSchema {
    // A branded string is a string.
    if (t.types.some((m) => m.flags & ts.TypeFlags.StringLike)) {
      const lit = t.types.find((m) => m.flags & ts.TypeFlags.StringLiteral);
      return lit ? { const: (lit as ts.StringLiteralType).value } : { type: "string" };
    }
    if (t.types.some((m) => m.flags & ts.TypeFlags.NumberLike)) return { type: "number" };
    return objectSchema(t);
  }

  function objectSchema(t: ts.Type): JsonSchema {
    const props = checker.getPropertiesOfType(t);
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const p of props) {
      const decl = p.valueDeclaration ?? p.declarations?.[0];
      if (!decl) continue;
      const pt = checker.getTypeOfSymbolAtLocation(p, decl);
      // A method or a function-typed field is not data.
      if (pt.getCallSignatures().length && !(pt.flags & ts.TypeFlags.Union)) continue;
      const base = schemaOf(pt);
      const doc = docOf(p);
      properties[p.name] =
        doc && !("description" in base) && !("$ref" in base) ? { ...base, description: doc } : base;
      if (!(p.flags & ts.SymbolFlags.Optional)) required.push(p.name);
    }
    const out: JsonSchema = { type: "object" };
    if (Object.keys(properties).length) out.properties = properties;
    if (required.length) out.required = required;
    const stringIndex = checker.getIndexInfoOfType(t, ts.IndexKind.String);
    if (stringIndex) out.additionalProperties = schemaOf(stringIndex.type);
    else if (Object.keys(properties).length) out.additionalProperties = false;
    return out;
  }

  // ---- the call set

  let setDecl: ts.InterfaceDeclaration | undefined;
  apiFile.forEachChild((n) => {
    if (ts.isInterfaceDeclaration(n) && n.name.text === "OversightCallSet") setDecl = n;
  });
  if (!setDecl) throw new Error("OversightCallSet is not declared in contracts/api.ts");
  const setType = checker.getTypeAtLocation(setDecl.name);
  const methods: MethodSchemas[] = [];

  for (const prop of checker.getPropertiesOfType(setType)) {
    const decl = prop.valueDeclaration ?? prop.declarations?.[0];
    if (!decl) continue;
    const fn = checker.getTypeOfSymbolAtLocation(prop, decl);
    const sig = fn.getCallSignatures()[0];
    if (!sig) continue;
    const param = sig.getParameters()[0];
    let inputType: ts.Type | null = null;
    let inputOptional = false;
    if (param) {
      const pdecl = param.valueDeclaration ?? decl;
      inputType = checker.getTypeOfSymbolAtLocation(param, pdecl);
      inputOptional = !!(param.flags & ts.SymbolFlags.Optional);
      if (inputType.isUnion()) {
        const rest = inputType.types.filter(
          (m) => !(m.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)),
        );
        if (rest.length !== inputType.types.length) inputOptional = true;
        if (rest.length === 1) inputType = rest[0]!;
      }
    }
    const returnType = checker.getAwaitedType(sig.getReturnType()) ?? sig.getReturnType();
    const input = inputType ? schemaOf(inputType) : null;

    let inputProps: MethodSchemas["inputProps"] = null;
    if (inputType && !inputType.isUnion() && inputType.flags & ts.TypeFlags.Object) {
      inputProps = {};
    } else if (inputType && inputType.isIntersection()) {
      inputProps = {};
    }
    if (inputProps && inputType) {
      for (const p of checker.getPropertiesOfType(inputType)) {
        const pd = p.valueDeclaration ?? p.declarations?.[0];
        if (!pd) continue;
        inputProps[p.name] = {
          schema: schemaOf(checker.getTypeOfSymbolAtLocation(p, pd)),
          required: !(p.flags & ts.SymbolFlags.Optional),
        };
      }
    }
    methods.push({
      name: prop.name,
      doc: ts.displayPartsToString(prop.getDocumentationComment(checker)).trim(),
      deprecated: prop.getJsDocTags(checker).some((tag) => tag.name === "deprecated"),
      inputOptional,
      outputVoid: !!(returnType.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)),
      input,
      inputProps,
      output: schemaOf(returnType),
    });
  }

  const sortedDefs: Record<string, JsonSchema> = {};
  for (const key of Object.keys(defs).sort()) sortedDefs[key] = defs[key]!;
  return { $defs: sortedDefs, methods, notes: [...notes].sort() };
}
