import { notFound } from "next/navigation";

import { HELP_TOPICS, topicOf } from "@/components/company/support/helpTopics";
import { TextLink } from "@/components/ui";

export const dynamicParams = false;
export const generateStaticParams = () => HELP_TOPICS.map((topic) => ({ topic: topic.slug }));

export default async function HelpTopicPage({ params }: { params: Promise<{ topic: string }> }) {
  const topic = topicOf((await params).topic);
  if (!topic) notFound();
  return (
    <div className="page-stack">
      <TextLink href="/company/support">Back to help</TextLink>
      <h1>{topic.title}</h1>
      <p role="status">No articles yet.</p>
    </div>
  );
}
