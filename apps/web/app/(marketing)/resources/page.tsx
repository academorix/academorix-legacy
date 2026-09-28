import { pageRoute } from "@/components/marketing/page-route";

const route = pageRoute("resources");

export const generateMetadata = route.generateMetadata;
export default route.Page;
