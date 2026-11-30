import { servedHubParams } from "@/src/components/land/sections/library/hub-state";
import { collectionOgImage } from "@/src/functions/marketing/og";

const og = collectionOgImage("resource");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
// Only the hubs that are pages get a share image (a thin or withdrawn hub redirects).
export const generateStaticParams = async () => servedHubParams(await og.generateStaticParams());
export default og.Image;
