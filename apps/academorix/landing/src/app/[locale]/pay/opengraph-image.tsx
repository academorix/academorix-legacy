import { pageOgImage } from "@/src/functions/marketing/og";

// ACA-3144: the pay link's fragment page shares the generic card, as `/pay/<token>` does: the token
// stays in the browser's fragment, and the card names no invoice, payer or amount.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
