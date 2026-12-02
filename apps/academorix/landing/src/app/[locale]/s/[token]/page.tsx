// Share tokens are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { shareRoute } from "@/src/components/share/share-route";

const route = shareRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
