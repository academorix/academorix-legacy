import { pageOgImage } from "@/src/functions/marketing/og";

/** The Apps store home's share card (ACA-2603): the page document's title on the site's card. */
const og = pageOgImage("apps-store");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
