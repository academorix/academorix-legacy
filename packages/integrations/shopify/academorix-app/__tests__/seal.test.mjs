/*
 * The sealed left proof (src/seal.ts, ACA-2625): only this Worker's client secret opens it, only for
 * the connection it was made for, and a changed seal never opens. Secrets made locally, per run.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";

import { SEAL_PATTERN } from "../src/core/connect.ts";
import { openLeftProof, sealLeftProof } from "../src/core/seal.ts";
import { PK, PROOF, SECRET, STOREFRONT } from "./helpers.mjs";

const conn = { key: PK, shop: STOREFRONT };

test("a seal opens to the proof with the same secret and connection, and never holds it in the clear", async () => {
  const sealed = await sealLeftProof(PROOF, SECRET, conn);
  assert.match(sealed, SEAL_PATTERN);
  assert.ok(!sealed.includes(PROOF));
  assert.equal(await openLeftProof(sealed, SECRET, conn), PROOF);
  // A fresh nonce each time: two seals of one proof differ, both open.
  const again = await sealLeftProof(PROOF, SECRET, conn);
  assert.notEqual(again, sealed);
  assert.equal(await openLeftProof(again, SECRET, conn), PROOF);
});

test("another secret, another key or another shop does not open it", async () => {
  const sealed = await sealLeftProof(PROOF, SECRET, conn);
  assert.equal(await openLeftProof(sealed, randomBytes(32).toString("hex"), conn), null);
  assert.equal(
    await openLeftProof(sealed, SECRET, { key: `pk_live_ae1_${"R".repeat(32)}`, shop: STOREFRONT }),
    null,
  );
  assert.equal(
    await openLeftProof(sealed, SECRET, { key: PK, shop: "https://other.one.example" }),
    null,
  );
});

test("a changed or malformed seal does not open", async () => {
  const sealed = await sealLeftProof(PROOF, SECRET, conn);
  const flip = (i) => `${sealed.slice(0, i)}${sealed[i] === "A" ? "B" : "A"}${sealed.slice(i + 1)}`;
  for (const i of [0, 20, 60, sealed.length - 2])
    assert.equal(await openLeftProof(flip(i), SECRET, conn), null, `byte ${i}`);
  for (const bad of [
    undefined,
    null,
    42,
    "",
    sealed.slice(1),
    `${sealed}A`,
    `${sealed.slice(0, -1)}=`,
    "A".repeat(95),
  ])
    assert.equal(await openLeftProof(bad, SECRET, conn), null, String(bad));
});

test("only a proof is sealed", async () => {
  for (const bad of ["", "short", `${PROOF}x`, "=".repeat(43)])
    await assert.rejects(sealLeftProof(bad, SECRET, conn), /not a left proof/);
});
