import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("resources", "ar");
export const generateMetadata = route.generateMetadata;
export default route.Page;
