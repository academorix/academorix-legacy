import { describe, expect, it } from "vitest";

import {
  CODE_ALPHABET,
  CODE_LENGTH,
  INVITE_COOKIE,
  MARKER_TTL_SECONDS,
  clearedMarkerCookie,
  codeHash,
  displayInviteCode,
  isInviteToken,
  markerAge,
  markerCookie,
  markerFromCookie,
  newInviteCode,
  newMarker,
  normaliseInviteCode,
  sha256,
} from "../functions/invite-pass.function";

/* ACA-2144: the short invite code and the pending-invite cookie (pure helpers). */

const TENANT = `ten_${"0123456789abcdefghjkmnpqrs"}`;

describe("invite code", () => {
  it("is 8 Crockford base32 characters: no I, L, O or U", () => {
    expect(CODE_LENGTH).toBe(8);
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(new Set(CODE_ALPHABET).size).toBe(32);
    for (const ch of "ILOU") expect(CODE_ALPHABET).not.toContain(ch);
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const c = newInviteCode();
      expect(c).toMatch(/^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
      seen.add(c);
    }
    // 40 bits: 2000 draws never repeat in practice.
    expect(seen.size).toBe(2000);
  });

  it("shows with a dash and reads back however it was typed", () => {
    expect(displayInviteCode("K7QM4XPA")).toBe("K7QM-4XPA");
    expect(normaliseInviteCode("K7QM-4XPA")).toBe("K7QM4XPA");
    expect(normaliseInviteCode(" k7qm 4xpa ")).toBe("K7QM4XPA");
    // Look-alikes: O → 0, I and L → 1.
    expect(normaliseInviteCode("OIL0-1234")).toBe("01101234");
    for (const bad of ["K7QM-4XP", "K7QM-4XPAB", "UUUU-UUUU", "K7QM_4XPA", "", "x".repeat(40)])
      expect(normaliseInviteCode(bad)).toBeNull();
    expect(normaliseInviteCode(null)).toBeNull();
    expect(normaliseInviteCode(undefined)).toBeNull();
  });

  it("is stored as a namespaced hash, never as itself", () => {
    expect(codeHash("K7QM4XPA")).toMatch(/^[0-9a-f]{64}$/);
    expect(codeHash("K7QM4XPA")).not.toBe(sha256("K7QM4XPA"));
  });

  it("knows an older email's token by its shape only", () => {
    expect(isInviteToken(`${TENANT}.${"a".repeat(32)}`)).toBe(true);
    for (const bad of ["ten_x.y", `${TENANT}`, `${TENANT}.short`, 42, null])
      expect(isInviteToken(bad)).toBe(false);
  });
});

describe("pending-invite cookie", () => {
  it("is httpOnly, Secure, same-site and host-only", () => {
    const m = newMarker(TENANT);
    expect(m.value).toMatch(new RegExp(`^${TENANT}\\.[\\w-]{43}$`));
    const c = markerCookie(m, 3600);
    expect(c.startsWith(`${INVITE_COOKIE}=${m.value}; `)).toBe(true);
    expect(INVITE_COOKIE.startsWith("__Host-")).toBe(true);
    for (const attr of ["Path=/", "Max-Age=3600", "HttpOnly", "Secure", "SameSite=Lax"])
      expect(c).toContain(attr);
    expect(c).not.toContain("Domain=");
    expect(clearedMarkerCookie).toContain("Max-Age=0");
  });

  it("is read back from a Cookie header; malformed or doubled copies are refused", () => {
    const m = newMarker(TENANT);
    expect(markerFromCookie(`a=1; ${INVITE_COOKIE}=${m.value}; b=2`)).toEqual(m);
    expect(markerFromCookie(undefined)).toBeNull();
    expect(markerFromCookie("a=1")).toBeNull();
    expect(markerFromCookie(`${INVITE_COOKIE}=${TENANT}.short`)).toBeNull();
    expect(markerFromCookie(`${INVITE_COOKIE}=ten_x.${"a".repeat(43)}`)).toBeNull();
    const other = newMarker(TENANT);
    expect(
      markerFromCookie(`${INVITE_COOKIE}=${m.value}; ${INVITE_COOKIE}=${other.value}`),
    ).toBeNull();
  });

  it("lives an hour, never past the invite's own expiry", () => {
    const now = new Date("2026-11-26T12:00:00Z");
    expect(MARKER_TTL_SECONDS).toBe(3600);
    expect(markerAge(new Date("2026-12-01T12:00:00Z"), now)).toBe(3600);
    expect(markerAge(new Date("2026-11-26T12:10:00Z"), now)).toBe(600);
    expect(markerAge(new Date("2026-11-26T11:00:00Z"), now)).toBe(1);
  });
});
