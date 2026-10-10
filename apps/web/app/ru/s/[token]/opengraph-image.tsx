import { shareOgImage } from "@/lib/marketing/og";

const og = shareOgImage("ru");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
