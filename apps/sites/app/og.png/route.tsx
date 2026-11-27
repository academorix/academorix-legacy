import { DEFAULT_SHARE_IMAGE, shareCard } from "@/lib/seo";
import { currentSite } from "@/lib/site";
import { safeColor } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * The academy's share card (audit A2), 1200 × 630, per host: its name on its brand colour, with
 * the site address under it. Drawn from the public site data only: no logo or other picture is
 * fetched, so no person appears and nothing outside the Worker is called. Link previews use it
 * when the academy set neither a share image nor a logo (`shareImage`). An unknown host is the
 * plain 404 every other miss is. The card is the same whether or not the site is open to
 * crawlers: it holds nothing the page does not already show.
 *
 * Risk, stated plainly. `next/og` (resvg and yoga wasm plus a built-in font) has not been run on
 * the sites Worker by us. OpenNext for Cloudflare supports it (it swaps in the edge build and
 * bundles the wasm and font as modules) and, when no route uses it, aliases it to a throwing shim,
 * so this route is the only thing that adds that weight to the Worker bundle: a deploy that goes
 * over the Worker's size limit fails at upload, not at a visitor, and the fix is to delete this
 * route and `GENERATED_SHARE_IMAGE` (the page then falls back to the logo or `DEFAULT_SHARE_IMAGE`).
 * `scripts/check-worker-entry.mjs` does not cover it; `scripts/site-seo.test.mjs` pins that this
 * is the only user of `next/og`. At run time the card is drawn and read to the end here, and any
 * failure (the module, the wasm, the render) answers a short-lived redirect to the frame's own
 * PNG instead of a 500: a share preview never ends up worse than before the card existed. A
 * crawler that does not follow a redirect for an image shows none. A PNG, not an SVG, because
 * link-preview crawlers (Facebook, LinkedIn, X, WhatsApp, Slack) do not read an SVG `og:image`.
 */
export async function GET(): Promise<Response> {
  const found = await currentSite();
  if (!found)
    return new Response("Not found.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const card = shareCard({
    name: found.academy.name,
    host: found.primaryHost,
    brand: safeColor(found.academy.theme?.primary) ?? safeColor(found.academy.brandColor),
  });
  try {
    const { ImageResponse } = await import("next/og");
    const image = new ImageResponse(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          background: card.background,
          color: card.foreground,
        }}
      >
        <div
          style={{
            fontSize: card.titleSize,
            fontWeight: 700,
            lineHeight: 1.1,
            letterSpacing: "-0.02em",
            wordBreak: "break-word",
          }}
        >
          {card.title}
        </div>
        {card.subtitle ? (
          <div style={{ marginTop: 32, fontSize: 36, opacity: 0.8 }}>{card.subtitle}</div>
        ) : null}
      </div>,
      { width: 1200, height: 630 },
    );
    // Read to the end here: a render that fails inside the stream is caught below, not sent.
    const png = await image.arrayBuffer();
    return new Response(png, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=300, s-maxage=300",
      },
    });
  } catch {
    return new Response(null, {
      status: 302,
      headers: { Location: DEFAULT_SHARE_IMAGE, "Cache-Control": "no-store" },
    });
  }
}
