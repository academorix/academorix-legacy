import { pageOgImage } from "@/src/functions/marketing/og";

/** The home page's share card — also the site's default look for any card. */
const og = pageOgImage("home");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
