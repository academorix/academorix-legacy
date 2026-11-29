// The internal catalogue is noindex; its card is the brand's generic one (no page document).
import { pageOgImage } from "@/src/functions/marketing/og";

const og = pageOgImage("internal-motion");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
