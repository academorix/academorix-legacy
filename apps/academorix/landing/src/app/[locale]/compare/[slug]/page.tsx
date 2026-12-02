import { compareRoute } from "@/src/components/land/routes/compare-route";

const route = compareRoute();
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
