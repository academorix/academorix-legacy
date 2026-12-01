"use client";

/**
 * The route panel of the contact desk (ACA-2339): what the visitor chose in the hero's picker
 * decides what shows beside the form.
 *
 * - No choice yet (and the server render, so a page without JavaScript has it): "Every route", the
 *   compact list of the everyday routes. The pinned routes (safeguarding, data and privacy) are
 *   never in it: they are in the always-on band below, so no route is ever hidden.
 * - A choice: "Your route", its card with the audience's own line, the route's words and its
 *   action, links and address; the audience's other routes under it, compact.
 * - "Worried about a child": the safeguarding route on the warning surface, its notice large with
 *   its icon (colour is never the only signal).
 *
 * The region is `aria-live="polite"`; focus never moves. A change cross-fades the panel 8 px from
 * the start edge (`co-route-in`, --motion-snap, --ease-burst; mirrored right to left; none under
 * reduced motion).
 */
import { TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { ContactAudience, ContactDeskRoute } from "@/src/constants/marketing/content";

import { More, Status } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import { useContactAudience } from "./contact-audience";
import { CompanyIcon, CompanyPicto, MailLink } from "./parts";

export interface RoutePanelWords {
  yourRoute: string;
  everyRoute: string;
  everyHint: string;
  pinnedHint: string;
  newTab: string;
  coming: string;
}

/** A route's foot: its action (a secondary button, or a quiet link when compact), links, address. */
function RouteFoot({
  route,
  words,
  compact,
}: {
  route: ContactDeskRoute;
  words: RoutePanelWords;
  compact?: boolean;
}) {
  const live = route.links?.filter((l) => l.status !== "coming") ?? [];
  const coming = route.links?.filter((l) => l.status === "coming") ?? [];
  return (
    <>
      {route.action ? (
        compact ? (
          <More href={route.action.href}>{route.action.label}</More>
        ) : (
          <Cta className="mb-1" href={route.action.href} variant="secondary">
            {route.action.label}
          </Cta>
        )
      ) : null}
      {live.map((l) => (
        <More key={l.href + l.label} href={l.href}>
          {l.label}
        </More>
      ))}
      {route.email ? <MailLink email={route.email} newTabLabel={words.newTab} /> : null}
      {coming.map((l) => (
        <span key={l.label} className="flex min-h-8 items-center gap-2">
          <span className="text-[15px] font-semibold text-muted">{l.label}</span>
          <Status kind="coming">{words.coming}</Status>
        </span>
      ))}
    </>
  );
}

export function ContactRoutePanel({
  routes,
  audiences,
  words,
}: {
  routes: ContactDeskRoute[];
  audiences: ContactAudience[];
  words: RoutePanelWords;
}) {
  const chosen = useContactAudience();
  const audience = chosen ? audiences.find((a) => a.id === chosen) : undefined;
  const byId = (id: string) => routes.find((r) => r.id === id);
  const route = audience ? byId(audience.route) : undefined;

  let body;
  if (!audience || !route) {
    const everyday = routes.filter((r) => !r.pinned);
    body = (
      <article className="co-hx-card co-route">
        <h2 className="co-route-for">{words.everyRoute}</h2>
        <p className="ld-small m-0 text-muted">{words.everyHint}</p>
        <ul className="co-route-list">
          {everyday.map((r) => (
            <li key={r.id}>
              <CompanyPicto icon={r.icon} size="sm" />
              <div className="min-w-0">
                <h3 className="text-base leading-snug font-semibold">{r.title}</h3>
                <p className="ld-small mt-1 text-muted">{r.body}</p>
                <div className="co-route-links">
                  <RouteFoot compact route={r} words={words} />
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="ld-small m-0 text-muted">{words.pinnedHint}</p>
      </article>
    );
  } else if (audience.tone === "warning") {
    body = (
      <article key={audience.id} className="co-route co-route-in co-route-warn">
        <h2 className="co-route-for">{words.yourRoute}</h2>
        <div className="flex items-center gap-3.5">
          <span aria-hidden="true" className="co-route-warn-ico">
            {route.icon ? <CompanyIcon name={route.icon} /> : null}
          </span>
          <h3 className="ld-h3">{route.title}</h3>
        </div>
        {route.notice ? (
          <p className="co-big-notice">
            <TriangleExclamation aria-hidden="true" />
            <span>{route.notice}</span>
          </p>
        ) : null}
        <p className="m-0">{route.body}</p>
        <div className="co-route-foot">
          <RouteFoot route={route} words={words} />
        </div>
      </article>
    );
  } else {
    const also = (audience.also ?? []).map(byId).filter((r): r is ContactDeskRoute => Boolean(r));
    body = (
      <div key={audience.id} className="co-route-in flex flex-col gap-3.5">
        <article className="co-hx-card co-route">
          <h2 className="co-route-for">{words.yourRoute}</h2>
          <div className="flex items-center gap-3.5">
            <CompanyPicto icon={route.icon} />
            <h3 className="ld-h3">{route.title}</h3>
          </div>
          {audience.lead ? <p className="co-route-lead">{audience.lead}</p> : null}
          <p className="ld-small m-0 text-muted">{route.body}</p>
          <div className="co-route-foot">
            <RouteFoot route={route} words={words} />
          </div>
        </article>
        {also.map((r) => (
          <div key={r.id} className="co-route-also">
            <CompanyPicto icon={r.icon} size="sm" />
            <div className="min-w-0">
              <h3 className="text-[15px] leading-snug font-semibold">{r.title}</h3>
              <p className="ld-small mt-0.5 text-muted">{r.body}</p>
              <div className="co-route-links">
                <RouteFoot compact route={r} words={words} />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div aria-live="polite" className={cn("co-route-area")}>
      {body}
    </div>
  );
}
