import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("sports");
export const generateMetadata = route.generateMetadata;
export default route.Page;
