import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("solutions", "ar");
export const generateMetadata = route.generateMetadata;
export default route.Page;
