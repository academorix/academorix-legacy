import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("safety");
export const generateMetadata = route.generateMetadata;
export default route.Page;
