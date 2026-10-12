import { pageOgImage } from "@/lib/marketing/og";

// A magic link opens the app, so it shares the download card.
const og = pageOgImage("download", "ru");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
