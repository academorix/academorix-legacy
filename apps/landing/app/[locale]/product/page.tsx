import { pageRoute } from "@/src/components/land/page-route";

/** The platform overview (LandProductOverview boards): every capability, each linking to its page. */
const route = pageRoute("product");
export const generateMetadata = route.generateMetadata;
export default route.Page;
