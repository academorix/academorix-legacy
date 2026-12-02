import { pageOgImage } from "@/src/functions/marketing/og";

// ACA-3144: the deletion link's fragment page shares the generic card, as `/delete-account/<token>`
// does: nothing from the token, the account or the person.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
