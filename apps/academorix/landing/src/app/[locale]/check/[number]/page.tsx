// A typed number is looked up on request: not prerendered, not cached.
export const dynamic = "force-dynamic";
export const dynamicParams = true;
import { checkNumberRoute } from "@/src/components/land/routes/certificate-route";

const route = checkNumberRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
