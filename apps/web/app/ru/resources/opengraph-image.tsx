import { pageOgImage } from "@/lib/marketing/og";

const og = pageOgImage("resources", "ru");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
