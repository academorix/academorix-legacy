import { libraryOgImage } from "@/src/functions/marketing/og";

const og = libraryOgImage();
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
