// The QR link of a certificate: the token is the credential. Not prerendered, not cached.
export const dynamic = "force-dynamic";
export const dynamicParams = true;
import { certificateTokenRoute } from "@/src/components/land/routes/certificate-route";

const route = certificateTokenRoute();
export const generateMetadata = route.generateMetadata;
export default route.Page;
