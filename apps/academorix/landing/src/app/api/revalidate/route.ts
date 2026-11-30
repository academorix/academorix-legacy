/**
 * Sanity GROQ-webhook target: on publish/unpublish/delete, revalidate the cached reads of the
 * changed document (see the tags in `src/constants/marketing/content/index.ts`).
 *
 * Public surface on purpose (a webhook); every request must carry a valid
 * `sanity-webhook-signature` made with `SANITY_REVALIDATE_SECRET` — a secret a human sets on
 * the deployment and in the webhook (sanity.io/manage → API → Webhooks). Unset ⇒ 503.
 *
 * Webhook projection: `{_type, "slug": slug.current}`.
 */
import { revalidateTag } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { parseBody } from "next-sanity/webhook";

import { SANITY_TAG } from "@/src/functions/sanity/fetch.function";

interface WebhookPayload {
  _type?: string;
  slug?: string | null;
}

export async function POST(req: NextRequest) {
  const secret = process.env.SANITY_REVALIDATE_SECRET;
  if (!secret) {
    return NextResponse.json({ message: "Revalidation is not configured." }, { status: 503 });
  }
  try {
    // `true`: wait for Content Lake eventual consistency before we purge.
    const { isValidSignature, body } = await parseBody<WebhookPayload>(req, secret, true);
    if (!isValidSignature) {
      return NextResponse.json({ message: "Invalid signature." }, { status: 401 });
    }
    if (!body?._type || !/^[A-Za-z][\w.]*$/.test(body._type)) {
      return NextResponse.json({ message: "Missing _type." }, { status: 400 });
    }
    const tags = [`sanity:${body._type}`];
    if (body.slug) tags.push(`sanity:${body._type}:${body.slug}`);
    // Navigation and settings render on every page.
    if (body._type === "navigation" || body._type === "siteSettings") tags.push(SANITY_TAG);
    for (const tag of tags) revalidateTag(tag, "max");
    return NextResponse.json({ revalidated: tags });
  } catch (error) {
    console.error("[sanity] revalidate webhook failed", error);
    return NextResponse.json({ message: "Could not revalidate." }, { status: 500 });
  }
}
