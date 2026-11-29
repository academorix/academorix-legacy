// Sign request ids are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { pageOgImage } from "@/src/functions/marketing/og";

// A sign link opens the app, so it shares the generic download card — nothing from the id.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
