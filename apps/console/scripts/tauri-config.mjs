// Prints a Tauri config overlay (`tauri build --config "$(node scripts/tauri-config.mjs)"`) whose CSP
// allows only this build's API origin, taken from VITE_API_URL — nothing is hard-coded per environment.
import { pathToFileURL } from "node:url";

export function buildCsp(apiUrl) {
  const raw = (apiUrl ?? "").trim();
  if (!raw) throw new Error("VITE_API_URL is required to build the desktop CSP.");
  const u = new URL(raw); // throws on a malformed origin
  if (u.protocol !== "https:" && u.hostname !== "localhost")
    throw new Error(`VITE_API_URL must be https (got ${u.origin}).`);
  const ws = u.origin.replace(/^http/, "ws");
  return [
    "default-src 'self'",
    `connect-src 'self' ${u.origin} ${ws}`,
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
  ].join("; ");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  process.stdout.write(
    JSON.stringify({ app: { security: { csp: buildCsp(process.env.VITE_API_URL) } } }),
  );
