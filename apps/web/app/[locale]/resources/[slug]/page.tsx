import { collectionRoute } from "@/components/land/page-route";

const route = collectionRoute("resource");

export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
