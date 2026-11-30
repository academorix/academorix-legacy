import type { SiteFormView } from "@academorix/domain";

import { fill } from "@/src/functions/words.function";

import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { AppIcon, AppQr, AppSheet, appOf, appWords, getAppTitle, StoreBadges } from "./parts";

/*
 * "Your next step: get the app" on the done pages (canvas SiteAppDone): after a trial request or a
 * registration, the app's icon and name, what will show in it, both store badges, how to sign in
 * (the masked address or number the family gave, never in full) and the QR code for computers.
 * Shown while the academy keeps "After a trial request or registration" on (EditorApp) and the
 * service sent an app.
 */
export function AppBand({
  ctx,
  kind,
  view,
}: {
  ctx: SiteCtx;
  kind: "trial" | "register";
  view: Pick<SiteFormView, "channel" | "to">;
}) {
  const app = appOf(ctx);
  if (!app || app.done === false) return null;
  const w = appWords(ctx);
  const own = app.which === "own";
  const academy = ctx.academy.name;
  const body =
    kind === "trial"
      ? own
        ? w.doneTrialOwn
        : fill(w.doneTrialShared, { academy }, ctx.locale)
      : own
        ? w.doneRegOwn
        : fill(w.doneRegShared, { academy }, ctx.locale);
  const sms = view.channel === "sms";
  const signIn =
    kind === "trial"
      ? sms
        ? w.signInTrialSms
        : w.signInTrialEmail
      : sms
        ? w.signInRegSms
        : w.signInRegEmail;
  const [before, after] = signIn.split("{to}");
  return (
    <section aria-label={w.nextStep} className="ap-next">
      <AppSheet />
      <div className="ap-next-h">
        <AppIcon app={app} ctx={ctx} size="lg" />
        <span className="col g2">
          <span className="st-eyebrow">{w.nextStep}</span>
          <h2 className="st-h3">{getAppTitle(ctx, app)}</h2>
        </span>
      </div>
      <p className="st-body">{body}</p>
      <div className="ap-next-b">
        <div className="col ap-g12">
          <StoreBadges app={app} ctx={ctx} small />
          {view.to ? (
            <p className="row g8 top-a st-small st-muted">
              <Ic name={sms ? "phone" : "mail"} size={18} />
              <span>
                {before}
                <span dir="ltr" lang="en">
                  {view.to}
                </span>
                {after}
              </span>
            </p>
          ) : null}
        </div>
        <AppQr app={app} ctx={ctx} label={w.qrOpens} layout="sm" lead={w.scan} />
      </div>
    </section>
  );
}
