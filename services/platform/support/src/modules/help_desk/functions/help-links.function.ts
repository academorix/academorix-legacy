// Academorix file contract:
// Purpose: help links function, part of the help_desk module.
// Boundary: what help-links.function declares and nothing the rest of the help_desk module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import type { RouteHelp } from "../services/help-topics.service";
import type { HelpWire } from "../../support/functions/wire.function";

/*
 * The in-app help links (GET /support/help), from the platform setting `support.helpCentre.url`.
 *
 * ACA-2124: the setting's default is empty. With no Help Centre address the answer carries no
 * Help Centre link, no search link and no article list (every article opens a Help Centre page),
 * and the console and the phone app hide them. help.academorix.com serves the console until the
 * docs deploy lands (ACA-2088), so a pilot member must never be sent there through "Help". Ops
 * set the address again once it serves the Help Centre.
 */
export function helpLinks(
  centreUrl: string,
  lang: "en" | "ar" | "ru",
  route: string,
  entries: readonly RouteHelp[],
): HelpWire {
  const base = centreUrl.trim().replace(/\/+$/, "");
  if (!base) return { route, articles: [], helpCentreUrl: "", searchUrl: "" };
  return {
    route,
    articles: entries.map((x) => ({
      id: x.id,
      title: x.title,
      summary: x.summary,
      url: x.href ?? `${base}/${lang}/articles/${x.id}`,
    })),
    helpCentreUrl: `${base}/${lang}`,
    searchUrl: `${base}/${lang}/search`,
  };
}
