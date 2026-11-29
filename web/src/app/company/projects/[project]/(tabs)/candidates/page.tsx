import { Suspense } from "react";

import { CandidateBrowser } from "@/components/company/CandidateBrowser";
import { CvProcessing } from "@/components/company/CvProcessing";
import { CvUpload } from "@/components/company/CvUpload";

export default async function ProjectCandidatesPage({
  params,
}: {
  params: Promise<{ project: string }>;
}) {
  const { project } = await params;
  return (
    // useSearchParams needs a boundary so the page can still be built ahead of time.
    <div className="page-stack">
      <CvUpload projectId={project} />
      <CvProcessing projectId={project} />
      <Suspense>
        <CandidateBrowser projectId={project} />
      </Suspense>
    </div>
  );
}
