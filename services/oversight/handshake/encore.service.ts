import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { principalGuard } from "../../platform/service-kit/principal-guard";

assertSelfhostBoot("handshake");

/**
 * handshake — the inspection handshake between an Oversight inspector and the academy being visited
 * (ACA-859, Inspection IN-11, Oversight OV-5b): the 8-digit code from the server secret, the academy's
 * person confirming in their own Academorix app, and the one-time code to the licence contact for an
 * academy off Academorix. See README.md.
 */
export default new Service("handshake", {
  middlewares: [principalGuard],
});
