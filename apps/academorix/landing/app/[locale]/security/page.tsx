import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("security");
export const generateMetadata = route.generateMetadata;
export default route.Page;
