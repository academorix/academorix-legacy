// Pay links are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { pageOgImage } from "@/src/functions/marketing/og";

// A pay link shares the generic card — never the invoice, the payer or the amount.
const og = pageOgImage("download");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export default og.Image;
