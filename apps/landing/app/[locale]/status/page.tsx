import { pageRoute } from "@/components/land/page-route";

const route = pageRoute("status");
export const generateMetadata = route.generateMetadata;
export default route.Page;
