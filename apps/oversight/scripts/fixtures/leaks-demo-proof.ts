/*
 * A build-check fixture (src/functions/__tests__/dist-proof-fixture.test.ts): an entry that imports the demo-grade device proofs
 * the way a mistaken production screen would, statically. Built under NODE_ENV=production, the production check
 * (`check-no-fixtures.mjs --dist --mode production`) must fail on it. Never imported by the app.
 */
import { demoAssertionOf, handshakeCodeOf } from "@academorix/oversight-api/demo-proofs";

const leaked = {
  assertion: demoAssertionOf(String(Date.now()), "device"),
  code: handshakeCodeOf(String(Math.random()), Date.now()),
};
(globalThis as { leaked?: typeof leaked }).leaked = leaked;
