// A certificate address shares the generic card: never the number, the token, the name or the award.
export const dynamicParams = true;
import { pageOgImage } from "@/src/functions/marketing/og";

const og = pageOgImage("check");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
