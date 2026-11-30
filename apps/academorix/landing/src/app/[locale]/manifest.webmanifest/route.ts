import { webManifest } from "@/src/functions/marketing/web-app.function";
import { PRERENDERED_LOCALES, isLocale } from "@/src/functions/i18n/locale.function";

/**
 * Per-locale web app manifest: `/ar/manifest.webmanifest`, `/ru/manifest.webmanifest` (prerendered) and,
 * on demand, one for each other language.
 * English is served from `src/app/manifest.ts` at `/manifest.webmanifest` (no `/en` prefix).
 */
export async function generateStaticParams() {
  return PRERENDERED_LOCALES.filter((l) => l !== "en").map((locale) => ({ locale }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale) || locale === "en") {
    return new Response("Not found", { status: 404 });
  }
  return Response.json(await webManifest(locale), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
