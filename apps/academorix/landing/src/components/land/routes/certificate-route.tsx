/**
 * The three addresses of the public certificate check (board CertificateVerify):
 *
 *   /check            the form (and the no-JavaScript door: `/check?number=…` redirects to the next one)
 *   /check/<number>   the answer for a typed number: award, academy, dates, never a name
 *   /c/<token>        the QR on a certificate: the same answer plus the name as printed
 *
 * Pages of this kind are never prerendered, never cached, never indexed and never send a Referer:
 * the number and the token are credentials of their own. The generic title is the page's, the
 * metadata never resolves the number or the token, and the address is masked in analytics and
 * error reports (`src/functions/recognition/private-path.function.ts`). The service is `services/recognition`
 * (`src/functions/recognition/client.function.ts`); when it does not answer the page says so (board: "not available").
 */
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import {
  CertificateCheck,
  type CertificateView,
} from "@/src/components/land/sections/flows/certificate-check";
import { isLocale, localePath, type Locale } from "@/src/functions/i18n/locale.function";
import { getPage, type CertificateCheckSection } from "@/src/constants/marketing/content";
import { normaliseNumber } from "@/src/functions/recognition/client.function";
import { checkNumber, checkToken } from "@/src/functions/recognition/server.function";
import type { CheckOutcome } from "@/src/functions/recognition/client.function";

type LocaleParams = { params: Promise<{ locale: string }> };

/** The page document's one `certificateCheck` section, or a 404 when the dataset has none yet. */
async function load(raw: string): Promise<{ locale: Locale; section: CertificateCheckSection }> {
  if (!isLocale(raw)) notFound();
  const doc = await getPage("page", "check", raw);
  const section = doc?.sections.find(
    (s): s is CertificateCheckSection => s._type === "certificateCheck",
  );
  if (!section) notFound();
  return { locale: raw, section };
}

/** Generic title, noindex, no Referer. Never reads the number or the token. */
async function metadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  const doc = isLocale(locale) ? await getPage("page", "check", locale) : null;
  return {
    title: doc?.seo.title ?? "Certificate check",
    description: doc?.seo.description,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

/** A path segment as typed; a broken escape is left as it is (and is then "not found"). */
function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** What the service said, as the page's view. */
function viewOf(
  outcome: CheckOutcome,
  via: "number" | "token",
  number: string | undefined,
): CertificateView {
  if (outcome.kind === "limited")
    return { kind: "limited", seconds: outcome.retryAfterSeconds, number };
  if (outcome.kind === "unavailable") return { kind: "unavailable", number };
  return { kind: "answer", via, number, answer: outcome.answer, checkedAt: new Date() };
}

/** `/check` */
export function checkFormRoute() {
  type Params = LocaleParams & {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  };
  return {
    generateMetadata: metadata,
    async Page({ params, searchParams }: Params) {
      const { locale, section } = await load((await params).locale);
      // The form works without JavaScript: a plain GET lands here with `?number=`.
      const typed = (await searchParams).number;
      const value = (Array.isArray(typed) ? typed[0] : typed)?.trim().toUpperCase().slice(0, 64);
      if (value) redirect(localePath(`/check/${encodeURIComponent(value)}`, locale));
      return <CertificateCheck locale={locale} section={section} view={{ kind: "form" }} />;
    },
  };
}

/** `/check/<number>` */
export function checkNumberRoute() {
  type Params = { params: Promise<{ locale: string; number: string }> };
  return {
    generateMetadata: ({ params }: Params) => metadata({ params }),
    async Page({ params }: Params) {
      const { locale: raw, number } = await params;
      const { locale, section } = await load(raw);
      // A number that cannot be one is "not found" without asking (and is not echoed back).
      const typed = normaliseNumber(decoded(number));
      const outcome = await checkNumber(typed ?? "");
      return (
        <CertificateCheck
          locale={locale}
          section={section}
          view={viewOf(outcome, "number", typed ?? undefined)}
        />
      );
    },
  };
}

/** `/c/<token>` */
export function certificateTokenRoute() {
  type Params = { params: Promise<{ locale: string; token: string }> };
  return {
    generateMetadata: ({ params }: Params) => metadata({ params }),
    async Page({ params }: Params) {
      const { locale: raw, token } = await params;
      const { locale, section } = await load(raw);
      const outcome = await checkToken(token);
      return (
        <CertificateCheck
          locale={locale}
          section={section}
          view={viewOf(outcome, "token", undefined)}
        />
      );
    },
  };
}
