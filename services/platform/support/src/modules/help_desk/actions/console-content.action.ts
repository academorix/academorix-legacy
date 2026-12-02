// Academorix file contract:
// Purpose: The console's Studio-backed sign-in slides (public read) and "What's new" notes (member read), behind the console.content.sanity flag.
// Boundary: what console-content.action declares and nothing the rest of the help_desk module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { api, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { caller } from "#lib/authz";
import { guard } from "#lib/errors";
import { hitIp, type RateLimitRule } from "#lib/rate-limit";
import { appRequestLimits } from "../../support/actions/limits";
import type { SignInSlidesWire, WhatsNewNotesWire } from "../../support/functions/wire.function";
import {
  loadSlides,
  loadWhatsNew,
  slidesFor,
  whatsNewFor,
  type SlideContext,
} from "../services/console-content.service";
import { helpPersonasOf, type HelpLocale } from "../services/help-topics.service";

/*
 * The console's Studio-backed content (ACA-757, row C10):
 *
 *   GET /public/console-content?locale=&context=   the sign-in panel's slides (public: the sign-in
 *                                                  page draws before anyone is signed in)
 *   GET /support/whats-new?locale=                 the "What's new" notes for the caller's personas
 *
 * Both read the published Studio documents through ../services/console-content.service.ts
 * (cached per locale, public CDN, no token). An unreachable CDN, nothing published, or the
 * `console.content.sanity` flag off answers an EMPTY list, never an error: the console then shows
 * its built-in content, so sign-in never depends on Sanity. The flag is platform-wide and OFF in
 * production until the read has been seen working in staging (HIGH: a public read before sign-in).
 * The public read is counted per network like the other public reads (best effort: a cache outage
 * lets it through, the answer is public product words). Product words only, no person's data.
 */

/** The platform switch (packages/academorix/api/src/core/flags.ts). */
export const CONSOLE_CONTENT_FLAG = "console.content.sanity";

/** Public reads per network: generous, the sign-in page asks once per load and language. */
export const CONSOLE_CONTENT_IP = {
  bucket: "console-content-ip",
  max: 600,
  windowMs: 600_000,
} satisfies RateLimitRule;

const FLAG_TTL_MS = 30_000;
let flagCache: { at: number; on: boolean } | null = null;

/** Whether the Studio read is switched on; off whenever the flag store cannot answer. */
async function sanityContentOn(now = Date.now()): Promise<boolean> {
  if (flagCache && now - flagCache.at < FLAG_TTL_MS) return flagCache.on;
  try {
    const { on } = await config.platformCapabilityFlag({ key: CONSOLE_CONTENT_FLAG });
    flagCache = { at: now, on };
    return on;
  } catch (e) {
    warn("support: console content flag not read, serving the built-in content", {
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

const langOf = (locale: string | undefined): HelpLocale =>
  locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en";

interface ConsoleContentRequest {
  locale?: Query<string>;
  /** "signin" (default) or "signup". */
  context?: Query<string>;
}

export const consoleContent = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/public/console-content" },
  async (req: ConsoleContentRequest): Promise<SignInSlidesWire> =>
    guard(async () => {
      await hitIp(appRequestLimits, CONSOLE_CONTENT_IP);
      const context: SlideContext = req.context === "signup" ? "signup" : "signin";
      if (!(await sanityContentOn())) return { context, slides: [] };
      const all = await loadSlides(langOf(req.locale));
      return {
        context,
        slides: slidesFor(all, context).map((s) => ({
          id: s.slug,
          scene: s.scene,
          title: s.title,
          body: s.body ?? "",
          from: s.from,
          until: s.until,
        })),
      };
    }),
);

interface WhatsNewRequest {
  locale?: Query<string>;
}

export const whatsNew = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/whats-new" },
  async (req: WhatsNewRequest): Promise<WhatsNewNotesWire> =>
    guard(async () => {
      const a = caller();
      if (!(await sanityContentOn())) return { notes: [] };
      const all = await loadWhatsNew(langOf(req.locale));
      return {
        notes: whatsNewFor(all, helpPersonasOf(a.grants)).map((i) => ({
          id: i.slug,
          title: i.title,
          summary: i.summary,
          publishedAt: i.publishedAt,
          href: i.href,
        })),
      };
    }),
);

/** Test seam: forget the cached flag answer. */
export function _resetConsoleContentFlag(): void {
  flagCache = null;
}
