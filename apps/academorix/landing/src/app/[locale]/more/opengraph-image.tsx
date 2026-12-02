import { moreOgImage } from "@/src/components/land/routes/more-route";

const og = moreOgImage();
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
