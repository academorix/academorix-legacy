import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("careers");

export const generateMetadata = route.generateMetadata;
export default route.Page;
