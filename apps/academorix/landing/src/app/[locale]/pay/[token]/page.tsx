// Pay links are minted at runtime: opt back out of the layout's dynamicParams = false.
export const dynamicParams = true;
import { payRoute } from "@/src/components/pay/pay-route";

const route = payRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
