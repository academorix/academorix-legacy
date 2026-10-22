import { webManifest } from "@/lib/marketing/web-app";
import { LOCALES, isLocale } from "@/lib/i18n/locale";

/**
 * Per-locale web app manifest: Arabic `/ar/manifest.webmanifest`, Russian `/ru/manifest.webmanifest`.
 * English is served from `app/manifest.ts` at `/manifest.webmanifest` (no `/en` prefix).
 */
export async function generateStaticParams() {
  return LOCALES.filter((l) => l !== "en").map((locale) => ({ locale }));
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
