import { demoAssertionOf, handshakeCodeOf } from "@academorix/oversight-api/demo-proofs";

import { installCodeDeriver } from "../handshake.function.ts";
import { installDeviceProof } from "../passkey.function.ts";

/*
 * The demo's SIMULATED proofs, installed by importing this file. Nothing here is a security control: the
 * "signature" of the simulated passkey is the device id and the challenge in the clear, and the handshake code
 * is a keyless mix of the seed and the time; anyone can write either. This file and `@academorix/oversight-api/demo-proofs`
 * are reached only through `import("./demo/device-proofs")` in `main.tsx`, behind `isDemo`, so Vite drops them from
 * a production build; `scripts/check-no-fixtures.mjs` fails the source that imports them anywhere else and a
 * production dist that holds their strings.
 */

installDeviceProof({
  makeBinding: (bindingId) => ({ publicKeyId: `key_${bindingId}`, attestation: "unavailable" }),
  sign: ({ challenge, deviceId }) => demoAssertionOf(challenge, deviceId),
});
installCodeDeriver(handshakeCodeOf);
