/*
 * `fixture | http` from an app's env (`VITE_API_MODE` / `EXPO_PUBLIC_API_MODE`). Anything but
 * an explicit `http` with a URL is `fixture`, so a missing or mistyped variable never points
 * an app at a backend by accident. `…_API_SERVICES` (optional) widens which mapped services go
 * over http: `all`, or a comma list (`tenancy,identity,audit,people`).
 */

export type ApiMode =
  | { mode: "fixture" }
  | {
      mode: "http";
      /** API origin without a trailing slash, e.g. `http://localhost:4000`. */
      baseURL: string;
      /** Undefined = `DEFAULT_HTTP_SERVICES`. */
      services?: readonly string[] | "all";
    };

export function resolveApiMode(
  mode: string | undefined,
  url: string | undefined,
  services?: string | undefined,
): ApiMode {
  if (mode?.trim().toLowerCase() !== "http") return { mode: "fixture" };
  const base = url?.trim().replace(/\/+$/, "");
  if (!base) {
    console.warn("API mode is http but no API URL is set — using fixtures.");
    return { mode: "fixture" };
  }
  const s = services?.trim();
  if (!s) return { mode: "http", baseURL: base };
  if (s === "all") return { mode: "http", baseURL: base, services: "all" };
  return {
    mode: "http",
    baseURL: base,
    services: s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  };
}
