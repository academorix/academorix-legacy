import { api } from "encore.dev/api";
import { ai, config } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { clientIp, hit } from "../../../../../../platform/service-kit/rate-limit";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { publicHelpCounter } from "../../../infra/cache";
import {
  docsAnswerWire,
  docsCandidates,
  docsHelpSystem,
  docsKeywords,
  docsKeywordsSystem,
  DOCS_HELP_BUCKET,
  DOCS_HELP_CAPABILITY,
  DOCS_HELP_FLAG,
  DOCS_HELP_MAX_OUTPUT,
  DOCS_HELP_PER_VISITOR,
  DOCS_KEYWORDS_MAX_OUTPUT,
  DOCS_NOT_FOUND,
  localDocsAnswer,
  pickDocsSources,
  type DocsHelpWire,
} from "./docs-help-rule";
import { DOCS_HELP_CORPUS } from "../../assistant/generated/docs-help-corpus";
import { publicAiStatus, requirePublicTurnstile } from "./public-turnstile";
import { PUBLIC_TURNSTILE_ACTIONS } from "./public-turnstile-rule";
import {
  asPublicLocale,
  cleanQuestion,
  PUBLIC_HELP_FLAG,
  PUBLIC_QUESTION_MAX,
} from "../../help/functions/public-help-rule.function";

/*
 * The Help Centre Assistant (ACA-2732): `POST /assistant/public/docs-help` and its status, asked
 * by help.academorix.com (apps/academorix/docs `app/api/assistant/route.ts`) with no sign-in. Pure rules in
 * docs-help-rule.ts. It runs only while the global `ai.publicHelp` AND `ai.publicHelp.docs` flags
 * are on (otherwise `not_found`; `ai.publicHelp.docs` is off in every environment). The public Help
 * Centre articles only (generated/docs-help-corpus.ts, `assistant: false` left out), no tools, no
 * academy, no records; nothing stored but the platform's metering rows (counts, public bucket, under
 * `ai.publicHelp.dailyCapCredits`). An Arabic or Russian question the local match misses costs one
 * more short call that turns it into English search words. Rate limited per visitor address (hashed in the counter key,
 * kept for the hour only); a question with health or safeguarding words, an email address or a
 * phone number is answered here with no model call; an answer that cites none of the pages it was
 * given is never shown. While `ai.publicHelp.turnstile` is on, every question carries a Cloudflare
 * Turnstile token (action `docs-help`, public-turnstile.ts), checked before the per-visitor limit;
 * fail closed (ACA-2952).
 */

/** The visitor has no session: flags and the engine are asked as the platform (no academy, no member). */
const PLATFORM = () => ({
  authData: authAs({ tenantID: null, name: "Academorix Help Centre assistant" }),
});

const flagOn = (key: string): Promise<boolean> =>
  config
    .platformCapabilityFlag({ key })
    .then((r) => r.on)
    .catch(() => false);

/** Both switches: the public help chat (and its daily cap) and this Assistant. */
async function docsHelpOn(): Promise<boolean> {
  const [publicHelp, docs] = await Promise.all([flagOn(PUBLIC_HELP_FLAG), flagOn(DOCS_HELP_FLAG)]);
  return publicHelp && docs;
}

/**
 * `GET /assistant/public/docs-help/status` — whether the Help Centre shows the Assistant (no
 * sign-in), and, while the Turnstile check is asked, the public site key its widget renders with.
 */
export const docsHelpStatus = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "GET",
    path: "/assistant/public/docs-help/status",
  },
  async (): Promise<{ enabled: boolean; turnstileSiteKey?: string }> =>
    guard(async () => publicAiStatus(await docsHelpOn())),
);

export const docsHelp = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/assistant/public/docs-help",
    sensitive: true,
  },
  async (req: {
    question: string;
    locale?: string;
    /** The Cloudflare Turnstile token (action `docs-help`), while `ai.publicHelp.turnstile` is on. */
    turnstileToken?: string;
  }): Promise<DocsHelpWire> =>
    guard(async () => {
      if (!(await docsHelpOn())) throw coded.notFound("assistant_not_found", "not found");
      const locale = asPublicLocale(req.locale);
      const question = cleanQuestion(req.question);
      if (!question)
        throw coded.invalidArgument(
          "assistant_ask_question_under_characters",
          `Ask a question under ${PUBLIC_QUESTION_MAX} characters`,
        );
      // ACA-2952: a person, not a script, before any limit is spent or any model is asked.
      await requirePublicTurnstile(req.turnstileToken, PUBLIC_TURNSTILE_ACTIONS.docsHelp);
      // Per visitor address: the counter key is a hash of it, kept for the window only. Behind our
      // Workers without the edge proof every visitor shares the Workers' address, which the limiter
      // gives its larger shared allowance (lib/rate-limit.ts WORKER_EGRESS_FACTOR).
      await hit(
        publicHelpCounter,
        { bucket: DOCS_HELP_BUCKET, max: DOCS_HELP_PER_VISITOR, windowMs: 3_600_000 },
        visitorAddress(),
      );
      const local = localDocsAnswer(question, locale);
      if (local) return local;
      const candidates = docsCandidates(DOCS_HELP_CORPUS, locale);
      let sources = pickDocsSources(candidates, question);
      if (!sources.length && locale !== "en") {
        // Most articles are in English only: one short call turns the question into English
        // search words, matched locally as before. Nothing from it reaches the visitor.
        const words = await ai.generatePlatform(
          {
            bucket: "public",
            capability: DOCS_HELP_CAPABILITY,
            system: docsKeywordsSystem(),
            prompt: question,
            maxOutputTokens: DOCS_KEYWORDS_MAX_OUTPUT,
          },
          PLATFORM(),
        );
        sources = pickDocsSources(candidates, docsKeywords(words.text));
      }
      if (!sources.length) return DOCS_NOT_FOUND;
      const r = await ai.generatePlatform(
        {
          bucket: "public",
          capability: DOCS_HELP_CAPABILITY,
          system: docsHelpSystem(sources, locale),
          prompt: question,
          maxOutputTokens: DOCS_HELP_MAX_OUTPUT,
        },
        PLATFORM(),
      );
      return docsAnswerWire(r.text, sources, locale);
    }),
);

/** The caller's address ("unknown" outside an HTTP request, as in `encore test`). */
function visitorAddress(): string {
  try {
    return clientIp() || "unknown";
  } catch {
    return "unknown";
  }
}
