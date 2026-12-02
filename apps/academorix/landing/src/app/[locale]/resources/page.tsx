import { pageRoute } from "@/src/components/land/page-route";

const route = pageRoute("resources");

export const generateMetadata = route.generateMetadata;
export default route.Page;
