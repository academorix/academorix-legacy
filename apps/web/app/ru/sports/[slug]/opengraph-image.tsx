import { collectionOgImage, sportCard } from "@/lib/marketing/og";

const og = collectionOgImage("sport", "ru", sportCard);
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
export const generateStaticParams = og.generateStaticParams;
export default og.Image;
