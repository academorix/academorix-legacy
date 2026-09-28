import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("pricing");
export const generateMetadata = route.generateMetadata;
export default route.Page;
