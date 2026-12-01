import { describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import { testSlug } from "#lib/testing";

/*
 * ACA-2142: support's one-time operator bootstrap asks identity which of up to ten addresses are VERIFIED accounts.
 * An unknown address and an unverified account are absent; case does not matter; the answer holds ids only.
 */

const email = (label: string) => `${testSlug(label)}@example.test`;
const user = (address: string, verified: boolean) =>
  identity.createUser({
    email: address,
    name: "Boot Strap",
    password: null,
    givenName: "Boot",
    familyName: "Strap",
    verified,
  });

describe("verifiedUsersByEmail", () => {
  it("answers the verified accounts only, by lower-cased address", async () => {
    const ok = email("vbe-ok");
    const unverified = email("vbe-unv");
    const a = await user(ok, true);
    await user(unverified, false);
    const r = await identity.verifiedUsersByEmail({
      emails: [ok.toUpperCase(), unverified, email("vbe-none"), "not-an-address", ` ${ok} `],
    });
    expect(r.users).toEqual([{ email: ok, userId: a.userId }]);
  });

  it("answers nothing for an empty list and caps the list at ten", async () => {
    expect((await identity.verifiedUsersByEmail({ emails: [] })).users).toEqual([]);
    const many = Array.from({ length: 12 }, (_, i) => email(`vbe-many-${i}`));
    const created = await Promise.all(many.map((m) => user(m, true)));
    const r = await identity.verifiedUsersByEmail({ emails: many });
    expect(r.users).toHaveLength(10);
    expect(r.users.every((u) => created.some((c) => c.userId === u.userId))).toBe(true);
  });
});
