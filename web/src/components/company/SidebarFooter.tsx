"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ToggleIcon } from "@/components/ui";

import { FeedbackDialog } from "./FeedbackDialog";
import { useCompanyRole } from "./role";
import { Bar, limitWords, number, usePlanAndUsage } from "./UsageMeter";

/** The CVs used this period against the plan, for owners (members cannot open billing). */
function UsageCard() {
  const summary = usePlanAndUsage();
  if (!summary) return null;
  return (
    <div className="sidebar-usage" role="group" aria-label="CVs this period">
      <span className="sidebar-usage__text">
        <b>CVs this period</b>
        <span>
          {number(summary.cvs.used)} / {limitWords(summary.cvs.limit)}
        </span>
      </span>
      <Bar measure={summary.cvs} label="CVs used this period" />
    </div>
  );
}

/** Feedback and Support, kept below the navigation for every role; owners also see their usage. */
export function SidebarFooter() {
  const role = useCompanyRole();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const pathname = usePathname();
  return (
    <>
      {role === "owner" && <UsageCard />}
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
      <button
        type="button"
        className="ui-icon-item panel-group"
        onClick={() => setFeedbackOpen(true)}
      >
        <ToggleIcon name="feedback" />
        <span className="panel-label">Feedback</span>
      </button>
      <Link
        href="/company/support"
        className="ui-icon-item panel-group"
        aria-current={pathname.startsWith("/company/support") ? "page" : undefined}
      >
        <ToggleIcon name="support" />
        <span className="panel-label">Support</span>
      </Link>
    </>
  );
}
