/*
 * The control for the build-check fixture (src/functions/__tests__/dist-proof-fixture.test.ts): the same shape with nothing of the
 * demo, so the production check passes on it and a failure on `leaks-demo-proof.ts` is the proofs, not the harness.
 * Never imported by the app.
 */
const made = { at: Date.now(), word: "inspection" };
(globalThis as { made?: typeof made }).made = made;
