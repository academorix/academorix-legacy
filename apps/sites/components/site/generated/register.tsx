import { registerMetadata, renderRegister } from "../booking/register";
import { bookingMatches, REGISTER_BASE } from "../booking/model";
import type { GeneratedPage } from "./types";

/*
 * The registration hand-off (`/register`, `/register/group/<key>`): generated when the published
 * document has a programmes section and no page of its own at `/register`. Drawn by
 * components/site/booking/register.tsx from the live groups; it hands off to the academy's own
 * registration link and never collects a detail.
 */
export const registerPage: GeneratedPage = {
  kind: "register",
  matches: (path, doc) => bookingMatches(path, doc, REGISTER_BASE, "programmes"),
  needsLive: true,
  render: renderRegister,
  metadata: registerMetadata,
};
