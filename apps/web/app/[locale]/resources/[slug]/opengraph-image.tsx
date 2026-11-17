import { servedHubParams } from "@/components/land/sections/library/hub-route";
import { collectionOgImage } from "@/lib/marketing/og";

const og = collectionOgImage("resource");
export const alt = og.alt;
export const size = og.size;
export const contentType = og.contentType;
// Only the hubs that are pages get a share image (a thin or withdrawn hub redirects).
export const generateStaticParams = async () => servedHubParams(await og.generateStaticParams());
export default og.Image;
