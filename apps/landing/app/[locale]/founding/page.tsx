import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("founding");
export const generateMetadata = route.generateMetadata;
export default route.Page;
