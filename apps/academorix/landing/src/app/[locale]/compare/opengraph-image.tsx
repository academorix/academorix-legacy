import { compareHubOgImage } from "@/src/components/land/routes/compare-route";

const og = compareHubOgImage();
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
