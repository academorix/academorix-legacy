import { isLocale, localePath } from "@/src/functions/i18n/locale.function";
import { APP_LINKS, DOWNLOAD_HREF } from "@/src/functions/marketing/site.function";
import { storeLinkTarget } from "@/src/functions/marketing/store-link.function";

// Depends on the visitor's User-Agent.
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ locale: string }> };

export async function GET(request: Request, { params }: Params): Promise<Response> {
  const { locale } = await params;
  const download = localePath(DOWNLOAD_HREF, isLocale(locale) ? locale : "en");
  const target = storeLinkTarget(request.headers.get("user-agent"), APP_LINKS, download);
  return new Response(null, {
    status: 302,
    headers: {
      location: new URL(target, request.url).toString(),
      // The answer differs per device: a shared cache must not hand one device's store to another.
      "cache-control": "private, no-store",
      vary: "user-agent",
    },
  });
}
