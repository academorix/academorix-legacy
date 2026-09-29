import { pageRoute } from "@/components/marketing/page-route";
import { softwareLd } from "@/lib/marketing/seo";

const route = pageRoute("pricing", "en", { jsonLd: softwareLd });
export const generateMetadata = route.generateMetadata;
export default route.Page;
