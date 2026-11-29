import { collectionRoute } from "@/components/land/page-route";

const route = collectionRoute("legal");

export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
