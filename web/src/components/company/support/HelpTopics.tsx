"use client";

import Link from "next/link";
import { useState } from "react";

import { Card, Input } from "@/components/ui";

import { HELP_TOPICS } from "./helpTopics";

/** "How can we help?": a search over the topic cards. Each card opens its topic. */
export function HelpTopics() {
  const [search, setSearch] = useState("");
  const shown = HELP_TOPICS.filter((topic) =>
    topic.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <section className="help-topics" aria-labelledby="help-heading">
      <Card className="help-topics__hero" data-tint="lime">
        <h1 id="help-heading">How can we help?</h1>
        <Input
          label="Search help"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </Card>
      <ul className="help-topics__cards" aria-label="Help topics">
        {shown.map((topic) => (
          <li key={topic.slug}>
            <Link href={`/company/support/topics/${topic.slug}`} className="help-topics__link">
              <Card className="ui-card help-topics__card" data-tint={topic.tint}>
                {topic.title}
              </Card>
            </Link>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p role="status">No topics found.</p>}
    </section>
  );
}
