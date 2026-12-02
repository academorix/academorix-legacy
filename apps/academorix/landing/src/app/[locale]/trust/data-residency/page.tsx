import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("data-residency");
export const generateMetadata = route.generateMetadata;
export default route.Page;
