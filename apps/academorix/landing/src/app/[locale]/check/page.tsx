// The public certificate check: never prerendered, never cached (see the route file).
export const dynamic = "force-dynamic";
import { checkFormRoute } from "@/src/components/land/routes/certificate-route";

const route = checkFormRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
