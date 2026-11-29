import { pageRoute } from "@/components/land/page-route";

const route = pageRoute("demo");
export const generateMetadata = route.generateMetadata;
export default route.Page;
