import { isLocale, localePath } from "@/lib/i18n/locale";
import { DOWNLOAD_HREF, STORE_URLS } from "@/lib/marketing/site";
import { storeLinkTarget } from "@/lib/marketing/store-link";

// Depends on the visitor's User-Agent.
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ locale: string }> };

export async function GET(request: Request, { params }: Params): Promise<Response> {
  const { locale } = await params;
  const download = localePath(DOWNLOAD_HREF, isLocale(locale) ? locale : "en");
  const target = storeLinkTarget(request.headers.get("user-agent"), STORE_URLS, download);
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
