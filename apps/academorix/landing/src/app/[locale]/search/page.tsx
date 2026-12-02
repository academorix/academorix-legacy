// The website's search: never prerendered, never cached, the answer depends on `?q=` (see the route file).
export const dynamic = "force-dynamic";
import { searchRoute } from "@/src/components/land/routes/search-route";

const route = searchRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
