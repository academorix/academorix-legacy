import { pageRoute } from "@/components/land/page-route";
import { softwareLd } from "@/lib/marketing/seo";

const route = pageRoute("pricing", { jsonLd: softwareLd });
export const generateMetadata = route.generateMetadata;
export default route.Page;
