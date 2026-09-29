import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("solutions", "en");
export const generateMetadata = route.generateMetadata;
export default route.Page;
