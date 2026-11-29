import { factsOgImage } from "@/src/components/land/routes/facts-route";

const og = factsOgImage();
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
