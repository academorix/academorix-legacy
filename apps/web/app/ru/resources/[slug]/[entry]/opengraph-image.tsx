import { libraryOgImage } from "@/lib/marketing/og";

const og = libraryOgImage("ru");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
