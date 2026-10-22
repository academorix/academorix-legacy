import { collectionRoute } from "@/components/marketing/page-route";

const route = collectionRoute("solution");
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
