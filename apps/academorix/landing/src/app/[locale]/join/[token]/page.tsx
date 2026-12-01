// Invite tokens are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { joinRoute } from "@/src/components/join/join-route";

const route = joinRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
