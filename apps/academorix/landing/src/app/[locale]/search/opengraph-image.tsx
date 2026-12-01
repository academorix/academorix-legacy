// The search page shares the generic card of its document: never the words searched.
import { pageOgImage } from "@/src/functions/marketing/og";

const og = pageOgImage("search");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
