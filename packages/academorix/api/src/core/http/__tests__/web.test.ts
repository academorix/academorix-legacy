import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isApiError } from "../../errors";
import {
  beginSupportSession,
  dropSupportToken,
  endSupportSession,
  isSupportEndedError,
  isSupportFinancialError,
  readSupportToken,
  takeSupportEndedNotice,
} from "../support-session";
import {
  SAME_ORIGIN_API_PREFIX,
  createWebHttpClient,
  usesSameOriginApi,
  webApiBaseURL,
} from "../web";

/* The web factory and the support session it reads (ACA-2653 R1). */

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

const assign = vi.fn();

beforeEach(() => {
  vi.stubGlobal("window", { sessionStorage: memoryStorage(), location: { assign } });
  assign.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("same-origin API", () => {
  it("is the page's own /api on a custom domain, or on workers.dev (never in the desktop app)", () => {
    expect(usesSameOriginApi({ customDomain: true, desktop: false, flag: undefined })).toBe(true);
    expect(usesSameOriginApi({ customDomain: false, desktop: false, flag: "1" })).toBe(true);
    expect(usesSameOriginApi({ customDomain: false, desktop: true, flag: "1" })).toBe(false);
    expect(usesSameOriginApi({ customDomain: false, desktop: false, flag: "0" })).toBe(false);
  });

  it("builds the base from the origin or the configured API", () => {
    expect(SAME_ORIGIN_API_PREFIX).toBe("/api");
    expect(
      webApiBaseURL({ configured: "https://api.test", origin: "https://x.test", sameOrigin: true }),
    ).toBe("https://x.test/api");
    expect(
      webApiBaseURL({
        configured: "https://api.test",
        origin: "https://x.test",
        sameOrigin: false,
      }),
    ).toBe("https://api.test");
  });
});

describe("support session", () => {
  it("keeps the credential for this tab only and reloads as the member", () => {
    expect(readSupportToken()).toBeNull();
    beginSupportSession("tok_1");
    expect(readSupportToken()).toBe("tok_1");
    expect(assign).toHaveBeenCalledWith("/");
    dropSupportToken();
    expect(readSupportToken()).toBeNull();
  });

  it("leaving drops the credential, goes to the operator page and may leave a read-once notice", () => {
    beginSupportSession("tok_1");
    endSupportSession({ ended: true });
    expect(readSupportToken()).toBeNull();
    expect(assign).toHaveBeenLastCalledWith("/operator");
    expect(takeSupportEndedNotice()).toBe(true);
    expect(takeSupportEndedNotice()).toBe(false);
  });

  it("knows the two refusals of a support session by code and words", () => {
    expect(isSupportEndedError({ code: "unauthenticated", message: "Support access ended." })).toBe(
      true,
    );
    expect(isSupportEndedError({ code: "unauthenticated", message: "Sign in." })).toBe(false);
    expect(
      isSupportFinancialError({
        code: "failed_precondition",
        message: "Not allowed during a support session.",
      }),
    ).toBe(true);
    expect(isSupportFinancialError("nope")).toBe(false);
    expect(isApiError(new Error("x"))).toBe(false);
  });
});

interface Seen {
  url: string;
  headers: Record<string, string>;
  credentials: RequestCredentials | undefined;
}

function recordingFetch(seen: Seen[]): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(init?.headers ?? {})) headers[k.toLowerCase()] = String(v);
    seen.push({ url: String(input), headers, credentials: init?.credentials });
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("createWebHttpClient", () => {
  const ask = async (seen: Seen[], extra: { supportToken?: () => string | null } = {}) => {
    const client = createWebHttpClient({
      baseURL: "https://api.test",
      fetch: recordingFetch(seen),
      scopePath: () => "t.eli.north",
      tenantHint: () => "ten_elite",
      ...extra,
    });
    await client.tenancy().catch(() => undefined);
  };

  it("sends the cookie, the tenant hint and the scope path by default", async () => {
    const seen: Seen[] = [];
    await ask(seen);
    expect(seen[0]?.credentials).toBe("include");
    expect(seen[0]?.headers.authorization).toBeUndefined();
    expect(seen[0]?.headers["x-tenant-hint"]).toBe("ten_elite");
    expect(seen[0]?.headers["x-scope-path"]).toBe("t.eli.north");
  });

  it("sends the support credential as the bearer, and not the cookie, while a session is held", async () => {
    const seen: Seen[] = [];
    await ask(seen, { supportToken: () => "tok_support" });
    expect(seen[0]?.headers.authorization).toBe("Bearer tok_support");
    expect(seen[0]?.credentials).toBe("omit");
  });
});
