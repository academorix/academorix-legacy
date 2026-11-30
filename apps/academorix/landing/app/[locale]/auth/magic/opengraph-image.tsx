import { pageOgImage } from "@/src/functions/marketing/og";

// A magic link opens the app, so it shares the download card.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
