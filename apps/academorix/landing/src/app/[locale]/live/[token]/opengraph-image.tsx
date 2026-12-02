// Live score tokens are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { pageOgImage } from "@/src/functions/marketing/og";

// ACA-3144: an older live score link shares the generic card, as `/pay/<token>` does. The image
// reads only the locale, never the token: nothing from the token, the match or the teams is drawn,
// and the image's own address is the link's path, so it reveals nothing the link did not.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
