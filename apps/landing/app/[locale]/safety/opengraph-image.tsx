import { pageOgImage } from "@/lib/marketing/og";

const og = pageOgImage("safety");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
