import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("oversight");
export const generateMetadata = route.generateMetadata;
export default route.Page;
