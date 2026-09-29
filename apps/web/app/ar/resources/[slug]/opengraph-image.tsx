import { collectionOgImage } from "@/lib/marketing/og";

const og = collectionOgImage("resource", "ar");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
