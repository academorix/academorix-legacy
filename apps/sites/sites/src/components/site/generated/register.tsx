import { bookingMatches, bookingView, hasPage, REGISTER_BASE, sectionsOf } from "../booking/model";
import { registerMetadata, renderRegister } from "../booking/register";
import { formStep } from "../booking-forms/model";
import { RegisterForms } from "../booking-forms/register";
import type { GeneratedPage } from "./types";

/*
 * Registration (`/register`, `/register/confirm`, `/register/done`; canvas SiteRegisterP1 / P2):
 * generated when the published document has a programmes section and no page of its own at
 * `/register`. With the academy's forms on, the form and its code of
 * src/components/site/booking-forms/register.tsx; otherwise, and for `/register/group/<key>`, the
 * hand-off to the academy's own registration link (booking/register.tsx).
 */
export const registerPage: GeneratedPage = {
  kind: "register",
  matches: (path, doc) =>
    bookingMatches(path, doc, REGISTER_BASE, "programmes") ||
    (!!formStep(path, REGISTER_BASE) &&
      !hasPage(doc, REGISTER_BASE) &&
      sectionsOf(doc, "programmes").length > 0),
  needsLive: true,
  render: (input) => {
    const view = bookingView(input.path, REGISTER_BASE);
    if (view && view.view !== "list") return renderRegister(input);
    return <RegisterForms input={input} />;
  },
  metadata: (input) => {
    const step = formStep(input.path, REGISTER_BASE);
    const base = registerMetadata({ ...input, path: step ? REGISTER_BASE : input.path });
    if (!base || !step || step === "start") return base;
    return { ...base, robots: { index: false, follow: false } };
  },
};
