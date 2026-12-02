import { pageOgImage } from "@/src/functions/marketing/og";

// ACA-3144: the live score link's fragment page shares the generic card: nothing from the token,
// the match or the teams.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
