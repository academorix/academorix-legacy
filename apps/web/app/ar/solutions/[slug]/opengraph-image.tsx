import { collectionOgImage, solutionCard } from "@/lib/marketing/og";

const og = collectionOgImage("solution", "ar", solutionCard);
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
