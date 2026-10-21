// Pay-link tokens are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { pageOgImage } from "@/lib/marketing/og";

// A pay link is personal, so it shares the generic download card — nothing from the token.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
