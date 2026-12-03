/**
 * @file athlete-photo-wires.test.ts
 * @description ACA-3954 (CTO ruling 3 Dec, child data): a realistic photo of a child is never a
 * list or profile avatar. Lists and profiles draw the athlete's 3D character or initials; the
 * photo goes only to a surface where photo consent and the viewer's role allow it.
 *
 *   - per wire: each audited wire that feeds a list, an avatar or a read model sends (or stores)
 *     `photoUrl: null` and no longer reads a row's photo;
 *   - read models: every write clears a stored copy, whatever its path or version (safety's
 *     clear stands outside the snapshot-version branch; reports' one upsert writes null);
 *   - surface (every production service file): no `photoUrl` is given anything but `null`, and
 *     no `photo_url` column is read (a property read, a raw row key or SQL that selects it;
 *     `SET photo_url = NULL` and `photo_url IS [NOT] NULL` stay allowed);
 *   - list wires (the audited wires above plus every file that imports an athlete row: people
 *     `AthleteRow` / `Athlete`, safety `AthleteRow` / `Athlete`, reports `RptAthleteRow`): no
 *     `imageUrl:` or `photo:` key carries an image (only null or a boolean such as a consent
 *     flag), and no object spreads an athlete row (`{ ...row }` would carry `photoUrl` out);
 *   - one allowed read, by exact path, line and text: `shareable.action.ts:73`, the Academorix
 *     ID shared record (an approved link, and person-registry projects it to the family's
 *     granted fields). Its one relay, the requesting academy's view in person-registry, is
 *     pinned the same way and passes the granted projection on without reading a row;
 *   - planted failures prove every rule still bites.
 *
 * A new wire that hands out an athlete's photo fails here and must be reviewed as a child-data
 * change. The spread rule resolves names inside one file (a typed parameter or variable, an
 * `em.find*` / `em.create` of an athlete row, a callback or loop over such rows); a row passed
 * through another module is caught by the per-wire markers and the `photoUrl` rule instead.
 * Purpose: keep child photos off list wires. Boundary: reads service source files only.
 * Runtime: plain vitest (no Encore runtime needed). Governing contract: Linear ACA-3954.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/** services/ */
const ROOT = resolve(__dirname, "../../..");

/** Production TypeScript under `dir`: no tests, no generated code. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory())
      return ["node_modules", ".encore", "encore.gen", "__tests__", "dist"].includes(e.name)
        ? []
        : sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts")
      ? [p]
      : [];
  });
}

const rel = (p: string) => relative(ROOT, p).split("\\").join("/");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

/** The wires ACA-3954 audited that feed a list, an avatar or a read model: each sends null. */
const WIRES: { wire: string; file: string; marker: string }[] = [
  {
    wire: "people teamRoster",
    file: "academorix/people/src/modules/athletes/actions/internal.action.ts",
    marker: "rosterEntryWire(e, x)",
  },
  {
    wire: "people athleteSummaries",
    file: "academorix/people/src/modules/athletes/actions/internal.action.ts",
    marker: "athleteSummaryWire(x, enrolments)",
  },
  {
    wire: "people roster + summary shapes",
    file: "academorix/people/src/modules/athletes/functions/photo-free-wires.function.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "people athleteWire (lists + profiles)",
    file: "academorix/people/src/modules/athletes/services/views.service.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "reports syncAthlete (read model)",
    file: "academorix/reports/src/modules/read_models/actions/internal.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "reports engine (store + athlete attendance)",
    file: "academorix/reports/src/modules/reports/services/engine.service.ts",
    marker: "name: a.name, photoUrl: null",
  },
  {
    wire: "safety read model + careContext",
    file: "care/safety/src/modules/read_model/actions/internal.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "safety family children",
    file: "care/safety/src/modules/family_safety/actions/family.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "safety coach session roster",
    file: "care/safety/src/modules/session_safety/actions/coach.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "front desk arrivals board",
    file: "desk/front-desk/src/modules/front_desk/actions/reception.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "scheduling session roster",
    file: "academorix/scheduling/src/modules/scheduling/actions/api.action.ts",
    marker: "photoUrl: null",
  },
];
const WIRE_FILES = new Set(WIRES.map((w) => w.file));

/** A place the scan may find a photo, by exact path, line and source text. */
type Allowed = { file: string; line: number; text: string; why: string };

/** The ONE allowed read of an athlete's photo: not a list or an avatar, gated on the server. */
const ALLOWED: Allowed[] = [
  {
    file: "academorix/people/src/modules/athletes/actions/shareable.action.ts",
    line: 73,
    text: "photoUrl: a.photoUrl ?? null",
    why:
      "Academorix ID shared record: person-registry calls it only for an approved link and " +
      "projects it to the fields the family granted (`photo` only when granted)",
  },
];

/**
 * The shared record's one relay: it reads no athlete row; it passes on the projection
 * `readShared` made of the record above (the family's grant of the photo field), behind
 * person_links.view and an approved link, every read audited.
 */
const RELAYS: Allowed[] = [
  {
    file: "id/person-registry/src/modules/person_registry/actions/views.action.ts",
    line: 399,
    text: "photoUrl: shared.photoUrl",
    why: "the requesting academy's shared-record view of the granted projection",
  },
];

// --- the scanner ---------------------------------------------------------------------------------

/** A finding: where, and the source text of the offending node (first line). */
type Hit = { file: string; line: number; text: string };

/** The athlete rows that carry a `photoUrl` column (people, safety, reports) and their types. */
const ATHLETE_ENTITIES = new Set(["AthleteRow", "Athlete", "RptAthleteRow"]);
const ENTITIES_MODULE = /\/database\/entities\/entities(\.ts)?$/;
/** em calls that answer one row of their first argument's entity, and those that answer a list. */
const ROW_LOADERS = new Set(["findOne", "findOneOrFail", "create", "getReference", "merge"]);
const LIST_LOADERS = new Set(["find", "findAll"]);
/** Array methods whose callback's first parameter is an element. */
const WALKERS = new Set([
  "map",
  "flatMap",
  "forEach",
  "filter",
  "find",
  "findLast",
  "some",
  "every",
]);
const LIST_KEEPERS = new Set(["filter", "slice", "sort", "toSorted", "toReversed", "concat"]);
const ROW_PICKERS = new Set(["find", "findLast", "at", "pop", "shift"]);

type Kind = "row" | "rows" | null;

/** Strip `await`, `as`, `!`, `satisfies` and parentheses. */
function unwrap(e: ts.Expression): ts.Expression {
  while (
    ts.isAwaitExpression(e) ||
    ts.isAsExpression(e) ||
    ts.isNonNullExpression(e) ||
    ts.isParenthesizedExpression(e) ||
    ts.isSatisfiesExpression(e)
  )
    e = e.expression;
  return e;
}

/** A value that is plainly no image: null, a boolean literal, a negation or a comparison. */
function plainlyNoImage(e: ts.Expression): boolean {
  const v = unwrap(e);
  const k = v.kind;
  if (
    k === ts.SyntaxKind.NullKeyword ||
    k === ts.SyntaxKind.TrueKeyword ||
    k === ts.SyntaxKind.FalseKeyword
  )
    return true;
  if (ts.isPrefixUnaryExpression(v) && v.operator === ts.SyntaxKind.ExclamationToken) return true;
  return (
    ts.isBinaryExpression(v) &&
    [
      ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,
      ts.SyntaxKind.LessThanToken,
      ts.SyntaxKind.GreaterThanToken,
    ].includes(v.operatorToken.kind)
  );
}

/** SQL text that reads `photo_url` (clearing it or testing it for null is no read). */
function sqlReadsPhoto(text: string): boolean {
  const rest = text
    .replace(/\bphoto_url\s*=\s*NULL\b/gi, "")
    .replace(/\bphoto_url\s+IS\s+(NOT\s+)?NULL\b/gi, "");
  return /\bphoto_url\b/.test(rest);
}

/** The local names this file imports for an athlete row from its service's entities module. */
function athleteImports(sf: ts.SourceFile): Set<string> {
  const out = new Set<string>();
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    if (!ENTITIES_MODULE.test(s.moduleSpecifier.text)) continue;
    const named = s.importClause?.namedBindings;
    if (named && ts.isNamedImports(named))
      for (const e of named.elements)
        if (ATHLETE_ENTITIES.has((e.propertyName ?? e.name).text)) out.add(e.name.text);
  }
  return out;
}

/**
 * Scan one source. Everywhere: a non-null `photoUrl` and a read of `photo_url`. In a list wire
 * (`listWire`, or any file importing an athlete row) also: an `imageUrl` / `photo` key carrying an
 * image, and an object spread of an athlete row.
 */
function scan(file: string, text: string, listWire = false): Hit[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const entities = athleteImports(sf);
  const wire = listWire || entities.size > 0;
  const hits: Hit[] = [];
  const hit = (n: ts.Node) =>
    hits.push({
      file,
      line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
      text: n.getText(sf).split("\n")[0]!.trim(),
    });

  /** The parameter or variable `id` names, found by walking out through the enclosing scopes. */
  function declarationOf(
    id: ts.Identifier,
  ): ts.ParameterDeclaration | ts.VariableDeclaration | null {
    const named = (d: ts.ParameterDeclaration | ts.VariableDeclaration) =>
      ts.isIdentifier(d.name) && d.name.text === id.text;
    for (let n: ts.Node | undefined = id.parent; n; n = n.parent) {
      if (ts.isFunctionLike(n)) for (const p of n.parameters) if (named(p)) return p;
      if (
        (ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isForStatement(n)) &&
        n.initializer &&
        ts.isVariableDeclarationList(n.initializer)
      )
        for (const d of n.initializer.declarations) if (named(d)) return d;
      if (ts.isBlock(n) || ts.isSourceFile(n) || ts.isCaseClause(n) || ts.isDefaultClause(n))
        for (const s of n.statements)
          if (ts.isVariableStatement(s))
            for (const d of s.declarationList.declarations) if (named(d)) return d;
    }
    return null;
  }

  /** What a written type names: an athlete row, a list of them, or neither. */
  function typeKind(t: ts.TypeNode | undefined): Kind {
    if (!t) return null;
    if (ts.isArrayTypeNode(t)) return typeKind(t.elementType) === "row" ? "rows" : null;
    if (ts.isTypeOperatorNode(t) || ts.isParenthesizedTypeNode(t)) return typeKind(t.type);
    if (ts.isUnionTypeNode(t)) {
      const kinds = t.types.map(typeKind);
      return kinds.includes("row") ? "row" : kinds.includes("rows") ? "rows" : null;
    }
    if (!ts.isTypeReferenceNode(t)) return null;
    const name = t.typeName.getText(sf);
    const [arg, keys] = t.typeArguments ?? [];
    if (entities.has(name)) return "row";
    if (name === "InferEntity" && arg && ts.isTypeQueryNode(arg))
      return entities.has(arg.exprName.getText(sf)) ? "row" : null;
    if (["Array", "ReadonlyArray"].includes(name)) return typeKind(arg) === "row" ? "rows" : null;
    if (["Readonly", "Partial", "Required"].includes(name)) return typeKind(arg);
    const photoKey = keys?.getText(sf).includes('"photoUrl"') ?? false;
    if (name === "Pick") return photoKey && typeKind(arg) === "row" ? "row" : null;
    if (name === "Omit") return !photoKey && typeKind(arg) === "row" ? "row" : null;
    return null;
  }

  /** What an expression holds: an athlete row, a list of them, or neither. */
  function exprKind(e: ts.Expression, depth = 0): Kind {
    if (depth > 8) return null;
    const v = unwrap(e);
    if (ts.isIdentifier(v)) return identKind(v, depth + 1);
    if (ts.isElementAccessExpression(v))
      return exprKind(v.expression, depth + 1) === "rows" ? "row" : null;
    if (ts.isConditionalExpression(v))
      return exprKind(v.whenTrue, depth + 1) ?? exprKind(v.whenFalse, depth + 1);
    if (ts.isBinaryExpression(v))
      return exprKind(v.left, depth + 1) ?? exprKind(v.right, depth + 1);
    if (!ts.isCallExpression(v)) return null;
    const callee = v.expression;
    const method = ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : ts.isIdentifier(callee)
        ? callee.text
        : null;
    if (!method) return null;
    const first = v.arguments[0] && unwrap(v.arguments[0]);
    if (first && ts.isIdentifier(first) && entities.has(first.text)) {
      if (ROW_LOADERS.has(method)) return "row";
      if (LIST_LOADERS.has(method)) return "rows";
    }
    if (
      ts.isPropertyAccessExpression(callee) &&
      exprKind(callee.expression, depth + 1) === "rows"
    ) {
      if (ROW_PICKERS.has(method)) return "row";
      if (LIST_KEEPERS.has(method)) return "rows";
    }
    return null;
  }

  /** What a name holds, from its declaration: written type, initialiser, loop or callback. */
  function identKind(id: ts.Identifier, depth: number): Kind {
    const d = declarationOf(id);
    if (!d) return null;
    const byType = typeKind(d.type);
    if (byType) return byType;
    if (ts.isVariableDeclaration(d)) {
      const list = d.parent;
      if (
        ts.isVariableDeclarationList(list) &&
        ts.isForOfStatement(list.parent) &&
        list.parent.initializer === list
      )
        return exprKind(list.parent.expression, depth) === "rows" ? "row" : null;
      return d.initializer ? exprKind(d.initializer, depth) : null;
    }
    const fn = d.parent;
    const call = fn.parent;
    if (
      fn.parameters[0] === d &&
      (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
      ts.isCallExpression(call) &&
      call.arguments[0] === fn &&
      ts.isPropertyAccessExpression(call.expression) &&
      WALKERS.has(call.expression.name.text)
    )
      return exprKind(call.expression.expression, depth) === "rows" ? "row" : null;
    return null;
  }

  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAssignment(n)) {
      const key = ts.isIdentifier(n.name) || ts.isStringLiteral(n.name) ? n.name.text : null;
      const isNull = unwrap(n.initializer).kind === ts.SyntaxKind.NullKeyword;
      if ((key === "photoUrl" || key === "photo_url") && !isNull) hit(n);
      if (wire && (key === "imageUrl" || key === "photo") && !plainlyNoImage(n.initializer)) hit(n);
    } else if (ts.isShorthandPropertyAssignment(n)) {
      const key = n.name.text;
      if (key === "photoUrl" || (wire && (key === "imageUrl" || key === "photo"))) hit(n);
    } else if (ts.isPropertyAccessExpression(n) && n.name.text === "photo_url") {
      hit(n);
    } else if (
      ts.isElementAccessExpression(n) &&
      ts.isStringLiteralLike(n.argumentExpression) &&
      n.argumentExpression.text === "photo_url"
    ) {
      hit(n);
    } else if (
      (ts.isStringLiteral(n) ||
        ts.isNoSubstitutionTemplateLiteral(n) ||
        ts.isTemplateLiteralToken(n)) &&
      !(ts.isPropertyAssignment(n.parent) && n.parent.name === n) &&
      !(ts.isElementAccessExpression(n.parent) && n.parent.argumentExpression === n) &&
      sqlReadsPhoto(n.text)
    ) {
      hit(n);
    } else if (wire && ts.isSpreadAssignment(n) && exprKind(n.expression) === "row") {
      hit(n);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

const same = (h: Hit, a: Allowed) => h.file === a.file && h.line === a.line && h.text === a.text;
const show = (h: Hit) => `${h.file}:${h.line}: ${h.text}`;

describe("ACA-3954 athlete photo wires", () => {
  describe.each(WIRES)("$wire", ({ file, marker }) => {
    const text = read(file);
    it("sends no photo (null) and reads none from the row", () => {
      expect(text).toContain(marker);
      expect(scan(file, text, true).map(show)).toEqual([]);
    });
  });

  it("no production service file hands out a photo outside the one allowed read", () => {
    const offenders: string[] = [];
    const seen = new Map<Allowed, number>();
    for (const p of sources(ROOT)) {
      const file = rel(p);
      if (file.includes("/database/entities/")) continue; // column definitions, not wires
      const text = readFileSync(p, "utf8");
      if (!/photo|imageUrl/.test(text)) continue;
      for (const h of scan(file, text, WIRE_FILES.has(file))) {
        const ok = [...ALLOWED, ...RELAYS].find((a) => same(h, a));
        if (ok) seen.set(ok, (seen.get(ok) ?? 0) + 1);
        else offenders.push(show(h));
      }
    }
    expect(offenders).toEqual([]);
    for (const a of [...ALLOWED, ...RELAYS])
      expect({ at: `${a.file}:${a.line}`, seen: seen.get(a) ?? 0 }).toEqual({
        at: `${a.file}:${a.line}`,
        seen: 1,
      });
  });

  it("the allow-list is the shared record alone, named by exact path and line", () => {
    expect(ALLOWED.map((a) => `${a.file}:${a.line}`)).toEqual([
      "academorix/people/src/modules/athletes/actions/shareable.action.ts:73",
    ]);
    const shareable = read(ALLOWED[0]!.file).split("\n");
    expect(shareable[72]!.trim()).toBe(`${ALLOWED[0]!.text},`);
  });

  it("safety clears a stored copy on every snapshot, stale or unversioned too", () => {
    const text = read("care/safety/src/modules/read_model/actions/internal.action.ts");
    const fn = text.slice(
      text.indexOf("export async function upsertAthlete("),
      text.indexOf("export async function upsertTeam("),
    );
    const stale = fn.indexOf("A newer (or any versioned) snapshot already stands");
    // At the function's top level (two spaces), after the version branch: not inside it.
    const clear = fn.indexOf("\n  x.photoUrl = null;");
    expect(stale).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(stale);
    expect(clear).toBeLessThan(fn.indexOf("if (req.guardians)"));
  });

  it("reports stores null on every athlete write (sync endpoint and athlete-registered)", () => {
    const text = read("academorix/reports/src/modules/read_models/actions/internal.action.ts");
    const fn = text.slice(
      text.indexOf("async function upsertAthlete("),
      text.indexOf("// --- apply: events"),
    );
    expect(fn).toContain("photoUrl: null");
    expect(fn).not.toContain("...data");
    expect(text).toContain("applyAthleteRegistered");
    expect(text.match(/\bupsertAthlete\(em,/g)?.length).toBe(2);
  });

  it("the relay passes on only the family's granted projection of the shared record", () => {
    const views = read(RELAYS[0]!.file);
    expect(views).toContain("readShared(l, profile, now)");
    expect(views).toContain('"person_links.view"');
    expect(views).toContain(`...(shared.photoUrl !== undefined ? { ${RELAYS[0]!.text} } : {}),`);
  });

  describe("planted failures: every rule still bites", () => {
    const one = (src: string, listWire = false) => scan("planted.ts", src, listWire).length;
    const rows =
      'import { AthleteRow, type Athlete } from "../../../database/entities/entities";\n';
    const rpt = 'import { RptAthleteRow } from "../../../database/entities/entities";\n';

    it("photoUrl: a read value or a shorthand", () => {
      expect(one("const w = { photoUrl: x.photoUrl ?? null };")).toBe(1);
      expect(one("const w = { name, photoUrl };")).toBe(1);
      expect(one("const w = { photoUrl: r.mediaConsent ? r.photoUrl : null };")).toBe(1);
      expect(one("const w = { photoUrl: null };\ntype W = { photoUrl?: string | null };")).toBe(0);
    });

    it("photo_url: a property read, a raw row key or SQL that selects it", () => {
      expect(one("const u = r.photo_url;")).toBe(1);
      expect(one('const u = r["photo_url"];')).toBe(1);
      expect(one("const w = { photo_url: r.url };")).toBe(1);
      expect(one('const q = "SELECT id, photo_url FROM athletes";')).toBe(1);
      expect(one("const q = `SELECT a.photo_url FROM athletes a WHERE id = ${id}`;")).toBe(1);
      expect(one('const q = "UPDATE a SET photo_url = NULL WHERE photo_url IS NOT NULL";')).toBe(0);
      expect(one("// photo_url is cleared on every write\nconst w = { photo_url: null };")).toBe(0);
    });

    it("imageUrl / photo keys in a list wire (a consent flag stays allowed)", () => {
      expect(one("const w = { imageUrl: a.image };", true)).toBe(1);
      expect(one("const w = { photo: a.photoUrl };", true)).toBe(1);
      expect(one("const w = { photo, imageUrl };", true)).toBe(2);
      expect(one(`${rows}const w = { photo: a.picture };`)).toBe(1);
      expect(
        one("const w = { photo: true, imageUrl: null, x: { photo: s === 'given' } };", true),
      ).toBe(0);
      expect(one("const w = { photo: coach.photo };")).toBe(0); // not a list wire: staff photos
    });

    it("spreads of an athlete row (people, safety, reports) in a list wire", () => {
      expect(
        one(
          `${rows}const a = await em.findOne(AthleteRow, { id });\nconst w = { ...a, photoUrl: null };`,
        ),
      ).toBe(1);
      expect(
        one(
          `${rows}const xs = await em.find(AthleteRow, {});\nconst w = xs.map((x) => ({ ...x }));`,
        ),
      ).toBe(1);
      expect(
        one(
          `${rows}const xs = await em.find(AthleteRow, {});\nfor (const x of xs) out.push({ ...x });`,
        ),
      ).toBe(1);
      expect(
        one(
          `${rows}const xs = await em.find(AthleteRow, {});\nconst w = { ...xs.find((x) => x.id === id)! };`,
        ),
      ).toBe(1);
      expect(one(`${rows}function wire(row: Athlete) { return { ...row, name: row.name }; }`)).toBe(
        1,
      );
      expect(
        one(
          `${rows}function wire(row: InferEntity<typeof AthleteRow> | null) { return { ...row }; }`,
        ),
      ).toBe(1);
      expect(
        one(`${rpt}const r = await em.findOneOrFail(RptAthleteRow, id);\nconst w = { ...r };`),
      ).toBe(1);
      expect(
        one(`${rows}function w(a: Athlete) { return { ...athleteWire(a), medicalNotes: null }; }`),
      ).toBe(0);
      expect(
        one(`${rows}function w(a: Pick<Athlete, "id" | "firstName">) { return { ...a }; }`),
      ).toBe(0);
      expect(one(`${rows}function w(o: { id: string }) { return { ...o }; }`)).toBe(0);
    });

    it("an allowed read moved to another line is no longer allowed", () => {
      const moved: Hit = { ...ALLOWED[0]!, line: 74 };
      expect(same(moved, ALLOWED[0]!)).toBe(false);
      expect(same({ ...ALLOWED[0]!, file: `x/${ALLOWED[0]!.file}` }, ALLOWED[0]!)).toBe(false);
    });
  });
});
