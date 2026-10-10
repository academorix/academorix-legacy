import { pageOgImage } from "@/lib/marketing/og";

/** The home page's share card — also the site's default look for any card. */
const og = pageOgImage("home", "ru");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
