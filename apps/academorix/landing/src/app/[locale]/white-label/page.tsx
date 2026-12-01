import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("white-label");
export const generateMetadata = route.generateMetadata;
export default route.Page;
