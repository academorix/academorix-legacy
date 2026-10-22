/**
 * The visitor's country from Cloudflare's `CF-IPCountry` header (row 20.17), so the pricing page
 * can DISPLAY the visitor's market currency before they pick one. Display only: what an academy
 * is charged follows its billing country in the backend, never this.
 *
 * Public on purpose (no data beyond the caller's own country); never cached across visitors.
 * `XX` (unknown) and `T1` (Tor) answer null.
 */
import { type NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  const raw = req.headers.get("cf-ipcountry")?.toUpperCase() ?? "";
  const country = /^[A-Z]{2}$/.test(raw) && raw !== "XX" && raw !== "T1" ? raw : null;
  return NextResponse.json({ country }, { headers: { "cache-control": "private, no-store" } });
}
