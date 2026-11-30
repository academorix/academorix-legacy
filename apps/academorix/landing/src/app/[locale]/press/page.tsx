import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("press");
export const generateMetadata = route.generateMetadata;
export default route.Page;
