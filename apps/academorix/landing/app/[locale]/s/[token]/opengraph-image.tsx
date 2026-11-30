// Share tokens are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { shareOgImage } from "@/src/functions/marketing/og";

const og = shareOgImage();
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
