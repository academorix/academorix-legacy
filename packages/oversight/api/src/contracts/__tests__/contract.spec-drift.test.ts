import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  OPENAPI_PATH,
  REGENERATE_HINT,
  SCHEMAS_PATH,
  SPEC_PATH,
  generateAll,
  readRegions,
  type Generated,
} from "../../../scripts/spec/generate";
import { OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../api";
import { OVERSIGHT_STEP_UP, STEP_UP_FOLLOWS_POLICY } from "../auth";
import {
  OVERSIGHT_READ_EXCEPTIONS,
  OVERSIGHT_ROUTES,
  matchRoute,
  type OversightMethod,
  type RouteSpec,
} from "../../core/http/routes";

/*
 * The route table is the source of truth of how the contract travels over HTTP. This suite keeps
 * it, the contract, the spec's generated tables, the OpenAPI file and the JSON Schemas in step.
 * A failure that says "run gen:spec" is a regenerate-and-commit; any other is a real disagreement.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const entries = Object.entries(OVERSIGHT_ROUTES) as [OversightMethod, RouteSpec][];
const writes = new Set<string>(OVERSIGHT_WRITES);

interface SchemaFile {
  methods: Record<
    string,
    {
      deprecated: boolean;
      inputOptional: boolean;
      inputFields: Record<string, boolean> | null;
      input: unknown;
      output: unknown;
    }
  >;
  $defs: Record<string, unknown>;
}

let cached: Generated | undefined;
const generated = () => (cached ??= generateAll());
const committedSchemas = JSON.parse(readFileSync(SCHEMAS_PATH, "utf8")) as SchemaFile;

describe("route table: shape", () => {
  it("has exactly the calls of the contract, each in the call's domain", () => {
    expect(Object.keys(OVERSIGHT_ROUTES).sort()).toEqual(
      Object.keys(OVERSIGHT_METHOD_DOMAINS).sort(),
    );
    for (const [method, route] of entries)
      expect(route.domain, method).toBe(OVERSIGHT_METHOD_DOMAINS[method]);
  });

  it("makes every write of the registry a non-GET with an Idempotency-Key", () => {
    for (const method of OVERSIGHT_WRITES) {
      const r = OVERSIGHT_ROUTES[method];
      expect(r.verb, `${method} is a write`).not.toBe("GET");
      expect(r.idempotent, method).toBe(true);
      expect(r.headers, method).toContain("Idempotency-Key");
    }
    for (const [method, r] of entries) {
      if (writes.has(method)) continue;
      expect(r.idempotent, `${method} is not a write`).toBe(false);
      expect(r.headers, method).not.toContain("Idempotency-Key");
    }
  });

  it("makes every read a GET, except the listed ones, each with its reason", () => {
    const notGet = entries.filter(([m, r]) => !writes.has(m) && r.verb !== "GET").map(([m]) => m);
    expect(notGet.sort()).toEqual(Object.keys(OVERSIGHT_READ_EXCEPTIONS).sort());
    for (const [method, reason] of Object.entries(OVERSIGHT_READ_EXCEPTIONS))
      expect(reason.length, method).toBeGreaterThan(20);
  });

  it("asks for a step-up exactly where OVERSIGHT_STEP_UP says", () => {
    for (const [method, r] of entries)
      expect(r.stepUp, method).toBe(
        (OVERSIGHT_STEP_UP as Partial<Record<string, string>>)[method] ?? null,
      );
    for (const purpose of new Set(Object.values(OVERSIGHT_STEP_UP)))
      expect(STEP_UP_FOLLOWS_POLICY, purpose).toHaveProperty(purpose);
    for (const [method, r] of entries.filter(([, e]) => e.stepUp))
      expect(r.session, method).not.toBe("none");
  });

  it("keeps verbs, status codes and flags consistent", () => {
    const schemas = committedSchemas.methods;
    for (const [method, r] of entries) {
      expect(["GET", "POST", "PUT", "PATCH", "DELETE"], method).toContain(r.verb);
      expect(r.levels === "-" || r.levels.includes(r.level), method).toBe(true);
      expect(r.headers.includes("X-Oversight-Request"), `${method} CSRF header`).toBe(
        r.verb !== "GET",
      );
      // A GET has no body; any other verb has no query.
      expect(r.verb === "GET" ? r.body : r.query, method).toEqual([]);
      expect(r.success === 204, `${method} 204 = no answer`).toBe(schemas[method]!.output === null);
      expect(r.success === 202, `${method} 202 = async`).toBe(r.async === true);
      expect(r.deprecated === true, `${method} deprecated`).toBe(schemas[method]!.deprecated);
    }
    for (const [method, r] of entries.filter(([, e]) => e.demoOnly))
      expect(r.deprecated, method).toBe(true);
    for (const [method, r] of entries.filter(([, e]) => e.governed)) {
      expect(r.verb, method).not.toBe("GET");
      expect(JSON.stringify(schemas[method]!.output), method).toContain("PendingApprovalAnswer");
    }
    for (const [method] of entries.filter(([, e]) => !e.governed))
      expect(JSON.stringify(schemas[method]!.output), method).not.toContain(
        "PendingApprovalAnswer",
      );
  });
});

describe("route table: services", () => {
  it("names the service that owns every route, and puts its path under that service's roots", () => {
    const roots = (path: string) => path.split("/")[1];
    for (const [method, r] of entries)
      expect(["oversight", "identity", "tenancy"], method).toContain(r.service);
    // `services/oversight` owns only Oversight's own data: never a sign-in root.
    for (const [method, r] of entries.filter(([, e]) => e.service === "oversight"))
      expect(["authority", "identity", "public"], `${method} ${r.path}`).not.toContain(
        roots(r.path),
      );
  });

  it("puts the authority's members, invitations, single sign-on and step-up in identity, the policy and context in tenancy", () => {
    const owner = (m: OversightMethod) => OVERSIGHT_ROUTES[m].service;
    for (const m of [
      "getInvitation",
      "acceptInvitation",
      "inviteOfficial",
      "removeOfficial",
      "getDirectoryConnection",
      "saveDirectoryConnection",
      "runSignInTest",
      "completeStepUp",
    ] as const)
      expect(owner(m), m).toBe("identity");
    expect(owner("saveSignInPolicy")).toBe("tenancy");
    expect(owner("getSession")).toBe("oversight");
  });

  it("moves the sign-in session's calls to its paths", () => {
    const at = (m: OversightMethod) => `${OVERSIGHT_ROUTES[m].verb} ${OVERSIGHT_ROUTES[m].path}`;
    // ACA-2952 u5: the invitation's token in the body, never the path.
    expect(at("getInvitation")).toBe("POST /public/authority/invitations/lookup");
    expect(at("acceptInvitation")).toBe("POST /authority/invitations/accept");
    expect(at("inviteOfficial")).toBe("POST /authority/invitations");
    expect(at("getDirectoryConnection")).toBe("GET /authority/sso");
    expect(at("saveDirectoryConnection")).toBe("PUT /authority/sso");
    expect(at("runSignInTest")).toBe("POST /authority/sso/test");
    expect(at("saveSignInPolicy")).toBe("PUT /authority/sign-in");
    expect(at("completeStepUp")).toBe("POST /identity/me/step-up");
  });

  it("maps the official's own sessions to Better Auth's routes, and the keep-alive to nothing", () => {
    const at = (m: OversightMethod) => `${OVERSIGHT_ROUTES[m].verb} ${OVERSIGHT_ROUTES[m].path}`;
    expect(at("listMySessions")).toBe("GET /auth/list-sessions");
    expect(at("revokeSession")).toBe("POST /auth/revoke-session");
    expect(at("signOutEverywhere")).toBe("POST /auth/revoke-other-sessions");
    expect(at("signOut")).toBe("POST /auth/sign-out");
    for (const m of ["listMySessions", "revokeSession", "signOutEverywhere", "signOut"] as const)
      expect(OVERSIGHT_ROUTES[m].service, m).toBe("identity");
    // A real server has no keep-alive: any request touches the realm's idle timer.
    expect(OVERSIGHT_ROUTES.extendSession.demoOnly).toBe(true);
    expect(OVERSIGHT_ROUTES.extendSession.deprecated).toBe(true);
  });

  it("has no placeholder left: the sign-in session answered, and the spec lists what is still open", () => {
    for (const [m, r] of entries) expect("placeholder" in r, m).toBe(false);
    const spec = readFileSync(SPEC_PATH, "utf8");
    expect(spec).toContain("Open questions to the sign-in session");
    expect(spec).not.toContain("TODO(signin-session)");
  });
});

describe("route table: paths", () => {
  it("has no two routes with one verb and one path shape", () => {
    const seen = new Map<string, string>();
    for (const [method, r] of entries) {
      const key = `${r.verb} ${r.path.replace(/:\w+/g, ":")}`;
      expect(seen.get(key), `${method} and ${seen.get(key)} share ${key}`).toBeUndefined();
      seen.set(key, method);
    }
  });

  it("writes plural-resource, kebab-case paths with parameters named after the input", () => {
    for (const [method, r] of entries) {
      expect(r.path.startsWith("/"), method).toBe(true);
      const segments = r.path.split("/").filter(Boolean);
      const paramSegments = segments.filter((seg) => seg.startsWith(":"));
      for (const seg of paramSegments)
        expect(seg, `${method} parameter`).toMatch(/^:[a-z][A-Za-z0-9]*$/);
      for (const seg of segments.filter((s) => !s.startsWith(":")))
        expect(seg, `${method} segment`).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      const params = paramSegments.map((seg) => seg.slice(1));
      expect(r.pathParams, `${method} pathParams`).toEqual(params);
      expect(new Set(params).size, `${method} repeats a parameter`).toBe(params.length);
    }
  });

  it("finds every route again from its own path", () => {
    for (const [method, r] of entries) {
      const concrete = r.path.replace(/:(\w+)/g, "x_$1");
      expect(matchRoute(r.verb, concrete)?.method, `${r.verb} ${r.path}`).toBe(method);
    }
  });
});

describe("route table: fields of the input", () => {
  it("puts every field of every input in exactly one place, and none that is not there", () => {
    for (const [method, r] of entries.filter(([, e]) => e.body === "whole")) {
      const m = committedSchemas.methods[method]!;
      expect(m.inputFields, `${method}: a whole body is for a union input`).toBeNull();
      expect(m.input, method).not.toBeNull();
      expect(r.pathParams, method).toEqual([]);
      expect(r.query, method).toEqual([]);
    }
    for (const [method, r] of entries) {
      if (r.body === "whole") continue;
      const m = committedSchemas.methods[method]!;
      const fields = Object.keys(m.inputFields ?? {});
      const placed = [
        ...r.pathParams,
        ...r.query,
        ...r.body,
        ...(r.idempotent && fields.includes("idempotencyKey") ? ["idempotencyKey"] : []),
      ];
      expect(new Set(placed).size, `${method} puts a field in two places`).toBe(placed.length);
      expect([...placed].sort(), `${method}: every field once`).toEqual([...fields].sort());
      expect(fields.includes("idempotencyKey"), `${method} key`).toBe(r.idempotent);
      expect(fields.includes("revision"), `${method} revision`).toBe(
        r.headers.includes("If-Match"),
      );
    }
    for (const [method, r] of entries.filter(([, e]) => e.headers.includes("If-Match")))
      expect(r.body, method).toContain("revision");
  });

  it("marks a path parameter required in the input", () => {
    for (const [method, r] of entries) {
      const fields = committedSchemas.methods[method]!.inputFields ?? {};
      for (const p of r.pathParams) expect(fields[p], `${method} :${p}`).toBe(true);
    }
  });
});

describe("generated files", () => {
  it("has the generated tables of the spec as the generator makes them now", () => {
    const committed = readRegions(readFileSync(SPEC_PATH, "utf8"));
    const now = generated().regions;
    expect(
      Object.keys(committed).sort(),
      `the regions of the spec differ: ${REGENERATE_HINT}`,
    ).toEqual(Object.keys(now).sort());
    for (const key of Object.keys(now))
      expect(
        committed[key] === now[key],
        `spec region ${key} is out of date: ${REGENERATE_HINT}`,
      ).toBe(true);
  }, 60_000);

  it("has the OpenAPI file as the generator makes it now", () => {
    expect(
      readFileSync(OPENAPI_PATH, "utf8") === generated().openApiJson,
      `apps/academorix/docs/src/internal/specs/oversight-api.openapi.json is out of date: ${REGENERATE_HINT}`,
    ).toBe(true);
  }, 60_000);

  it("has the JSON Schemas as the generator makes them now", () => {
    expect(
      readFileSync(SCHEMAS_PATH, "utf8") === generated().schemasJson,
      `src/core/http/schemas.generated.json is out of date: ${REGENERATE_HINT}`,
    ).toBe(true);
  }, 60_000);

  it("describes every route as one OpenAPI operation whose references all resolve", () => {
    const doc = JSON.parse(readFileSync(OPENAPI_PATH, "utf8")) as {
      openapi: string;
      paths: Record<string, Record<string, { operationId: string }>>;
      components: Record<string, Record<string, unknown>>;
    };
    expect(doc.openapi).toBe("3.1.0");
    const ids = Object.values(doc.paths).flatMap((p) => Object.values(p).map((o) => o.operationId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(Object.keys(OVERSIGHT_ROUTES).sort());
    expect(Object.keys(doc.components["securitySchemes"]!).sort()).toEqual([
      "officialSession",
      "portalSession",
    ]);
    const text = readFileSync(OPENAPI_PATH, "utf8");
    for (const m of text.matchAll(/"\$ref": "#\/([^"]+)"/g)) {
      let at: unknown = doc;
      for (const part of m[1]!.split("/")) at = (at as Record<string, unknown> | undefined)?.[part];
      expect(at, `unresolved reference ${m[1]}`).toBeDefined();
    }
  });

  it("keeps each generated JSON file under 3 MB", () => {
    for (const path of [OPENAPI_PATH, SCHEMAS_PATH])
      expect(readFileSync(path).length, path).toBeLessThan(3 * 1024 * 1024);
  });
});

describe("spec prose", () => {
  const spec = readFileSync(SPEC_PATH, "utf8");

  it("names a route that exists wherever its hand-written text gives one", () => {
    const prose = spec.replace(
      /<!-- gen:routes:start [\w-]+ -->[\s\S]*?<!-- gen:routes:end -->/g,
      "",
    );
    const found = [
      ...prose.matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9_\-/:{}.?=&[\]…*]+)/g),
    ];
    expect(found.length).toBeGreaterThan(5);
    for (const m of found) {
      const path = m[2]!
        .replace(/\{(\w+)\}/g, ":$1")
        .split("?")[0]!
        .replace(/\.\.\.$/, "");
      const concrete = path.replace(/:(\w+)/g, "x_$1");
      expect(matchRoute(m[1]!, concrete), `${m[1]} ${m[2]} is in the spec's text`).not.toBeNull();
    }
  });

  it("lists every ApiError reason the fixture throws", () => {
    const dir = resolve(HERE, "..", "..", "core", "fixture");
    const reasons = new Set<string>();
    for (const file of readdirSync(dir).filter(
      (f) => f.endsWith(".ts") && !f.endsWith(".test.ts"),
    )) {
      const source = ts.createSourceFile(
        file,
        readFileSync(resolve(dir, file), "utf8"),
        ts.ScriptTarget.ES2022,
        true,
      );
      const strings = (n: ts.Node) => {
        if (ts.isStringLiteralLike(n)) reasons.add(n.text);
        n.forEachChild(strings);
      };
      const reasonProps = (n: ts.Node) => {
        if (ts.isPropertyAssignment(n) && n.name.getText() === "reason") strings(n.initializer);
        n.forEachChild(reasonProps);
      };
      const visit = (n: ts.Node) => {
        if (ts.isNewExpression(n) && n.expression.getText() === "ApiError" && n.arguments) {
          if (n.arguments[3]) strings(n.arguments[3]);
          if (n.arguments[2]) reasonProps(n.arguments[2]);
        }
        n.forEachChild(visit);
      };
      visit(source);
    }
    expect(reasons.size).toBeGreaterThan(50);
    const missing = [...reasons].filter((r) => !spec.includes(`\`${r}\``));
    expect(missing, "reasons the fixture throws that the spec never names").toEqual([]);
  });
});
