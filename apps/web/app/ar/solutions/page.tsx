import { SolutionsIndexPage, solutionsIndexMetadata } from "@/components/marketing/routes/solutions-index";

export const metadata = solutionsIndexMetadata("ar");

export default function Page() {
  return <SolutionsIndexPage locale="ar" />;
}
