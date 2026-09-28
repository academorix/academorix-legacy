import { collectionRoute } from "@/components/marketing/page-route";

const route = collectionRoute("solution", "ar");
export const dynamicParams = false;
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
