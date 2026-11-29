import { pageOgImage } from "@/src/functions/marketing/og";

const og = pageOgImage("white-label");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
