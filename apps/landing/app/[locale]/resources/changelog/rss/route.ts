import { changelogRssRoute } from "@/src/components/land/sections/library/rss";

// The changelog's RSS feed, prerendered with the pages (one per language).
const route = changelogRssRoute();

export const dynamic = "force-static";
export const generateStaticParams = route.generateStaticParams;
export const GET = route.GET;
