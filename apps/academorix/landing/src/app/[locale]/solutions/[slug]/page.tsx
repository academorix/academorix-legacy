import { collectionRoute } from "@/src/components/land/page-route";

const route = collectionRoute("solution");
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
