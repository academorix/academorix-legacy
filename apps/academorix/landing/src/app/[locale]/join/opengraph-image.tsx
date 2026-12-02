import { pageOgImage } from "@/src/functions/marketing/og";

// ACA-3144: a family invite's fragment page opens the app, so it shares the generic download card,
// as `/join/<token>` does: nothing from the token.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
