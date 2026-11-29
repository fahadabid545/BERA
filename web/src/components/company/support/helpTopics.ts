/** The help topics, in the order the cards show them. Their articles are supplied by the owner. */
export const HELP_TOPICS = [
  { slug: "scoring", title: "Scoring and requirements", tint: "lilac" },
  { slug: "uploading", title: "Uploading CVs", tint: "sky" },
  { slug: "billing", title: "Billing and plans", tint: "peach" },
  { slug: "team-security", title: "Team and security", tint: "pink" },
  { slug: "sharing", title: "Sharing and exports", tint: "lime" },
  { slug: "account", title: "Account", tint: "sky" },
] as const;

export type HelpTopic = (typeof HELP_TOPICS)[number];
export const topicOf = (slug: string) => HELP_TOPICS.find((topic) => topic.slug === slug);
