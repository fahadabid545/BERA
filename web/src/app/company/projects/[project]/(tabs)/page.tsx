import { ProjectCharts } from "@/components/charts/ProjectCharts";

export default async function ProjectOverviewPage({
  params,
}: {
  params: Promise<{ project: string }>;
}) {
  const { project } = await params;
  return <ProjectCharts projectId={project} />;
}
