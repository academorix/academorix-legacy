import { productRoute } from "@/src/components/land/page-route";

/** The product tour: one page per part of the platform (`/product/schedule`, `/product/money`, …). */
const route = productRoute();
export const generateStaticParams = route.generateStaticParams;
export const generateMetadata = route.generateMetadata;
export default route.Page;
