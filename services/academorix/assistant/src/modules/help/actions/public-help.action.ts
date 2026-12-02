import { api } from "encore.dev/api";
import { ai, config } from "~encore/clients";

import { guard, coded } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { clientIp, hit } from "#lib/rate-limit";
import { publicHelpCounter } from "../../../infra/cache";
import { specialTerms } from "../../capabilities/functions/checks.function";
import {
  publicAiStatus,
  requirePublicTurnstile,
} from "../../ai_consent/functions/public-turnstile";
import { PUBLIC_TURNSTILE_ACTIONS } from "../../ai_consent/functions/public-turnstile-rule";
import { PUBLIC_HELP_CORPUS } from "../../assistant/generated/public-help-corpus";
import {
  asPublicLocale,
  cleanQuestion,
  PUBLIC_CANT_HELP,
  PUBLIC_HELP_CAPABILITY,
  PUBLIC_HELP_FLAG,
  PUBLIC_HELP_PER_VISITOR,
  PUBLIC_QUESTION_MAX,
  publicHelpSystem,
  visitorKey,
} from "../functions/public-help-rule.function";

/*
 * `POST /assistant/public/help` — the public website's help chat (plan ai-full-scope §11; pure
 * rules in public-help-rule.ts). No sign-in. Answers only while the global `ai.publicHelp` flag is
 * on: on in staging and production, off in development (`onFromLaunch`, flags.ts); off, it answers
 * `not_found` (ACA-2752 gap G6). Lawful basis: legitimate interest, answering visitors' questions
 * about the product (owner decision 2 Dec 2026, ACA-3153; counsel confirms after launch); every
 * surface shows the notice line before the first question (no personal details, answered by
 * Academorix AI, processed in the US or EU, not used to train models). The public marketing
 * corpus only, no tools, no academy, nothing stored but a metering row (counts) in the platform
 * public bucket; rate limited per visitor by a salted, day-scoped hash of their address; a health or safeguarding question is answered
 * locally with no model call, and an answer that brings such a word in is replaced by that line.
 * While `ai.publicHelp.turnstile` is on, every question carries a Cloudflare Turnstile token
 * (action `public-help`, public-turnstile.ts), checked before the per-visitor limit; fail closed.
 */

export interface PublicHelpWire {
  answer: string;
  /** True when answered here without a model (health / safeguarding words). */
  local: boolean;
  aiGenerated: boolean;
}

/**
 * The website's visitor has no session: flags and the engine are asked as the platform (no
 * academy, no member), so they read the global layer only.
 */
const PLATFORM = () => ({ authData: authAs({ tenantID: null, name: "Academorix public help" }) });

async function publicHelpOn(): Promise<boolean> {
  return config
    .capabilityFlag({ key: PUBLIC_HELP_FLAG }, PLATFORM())
    .then((r) => r.on)
    .catch(() => false);
}

/**
 * `GET /assistant/public/help/status` — whether the website shows the help chat (no sign-in), and,
 * while the Turnstile check is asked, the public site key its widget renders with (ACA-2952).
 */
export const publicHelpStatus = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "GET",
    path: "/assistant/public/help/status",
  },
  async (): Promise<{ enabled: boolean; turnstileSiteKey?: string }> =>
    guard(async () => publicAiStatus(await publicHelpOn())),
);

export const publicHelp = api(
  { expose: true, auth: false, method: "POST", path: "/assistant/public/help", sensitive: true },
  async (req: {
    question: string;
    locale?: string;
    /** The Cloudflare Turnstile token (action `public-help`), while `ai.publicHelp.turnstile` is on. */
    turnstileToken?: string;
  }): Promise<PublicHelpWire> =>
    guard(async () => {
      if (!(await publicHelpOn())) throw coded.notFound("assistant_not_found", "not found");
      const locale = asPublicLocale(req.locale);
      const question = cleanQuestion(req.question);
      if (!question)
        throw coded.invalidArgument(
          "assistant_ask_question_under_characters",
          `Ask a question under ${PUBLIC_QUESTION_MAX} characters`,
        );
      // ACA-2952: a person, not a script, before any limit is spent or any model is asked.
      await requirePublicTurnstile(req.turnstileToken, PUBLIC_TURNSTILE_ACTIONS.publicHelp);
      await hit(
        publicHelpCounter,
        { bucket: "public-help", max: PUBLIC_HELP_PER_VISITOR, windowMs: 3_600_000 },
        visitorKey(safeIp(), new Date()),
      );
      if (specialTerms(question).length)
        return { answer: PUBLIC_CANT_HELP[locale], local: true, aiGenerated: false };
      const r = await ai.generatePlatform(
        {
          bucket: "public",
          capability: PUBLIC_HELP_CAPABILITY,
          system: publicHelpSystem(PUBLIC_HELP_CORPUS, locale),
          prompt: question,
          maxOutputTokens: 400,
        },
        PLATFORM(),
      );
      const leaked = specialTerms(r.text).some(
        (t) => !specialTerms(PUBLIC_HELP_CORPUS).includes(t),
      );
      return leaked
        ? { answer: PUBLIC_CANT_HELP[locale], local: true, aiGenerated: false }
        : { answer: r.text, local: false, aiGenerated: true };
    }),
);

/** The caller's address, or null outside an HTTP request (encore test). */
function safeIp(): string | null {
  try {
    return clientIp() || null;
  } catch {
    return null;
  }
}
