import { pageRoute } from "@/src/components/land/page-route";
import { softwareLd } from "@/src/functions/marketing/seo";

const route = pageRoute("pricing", { jsonLd: softwareLd });
export const generateMetadata = route.generateMetadata;
export default route.Page;
