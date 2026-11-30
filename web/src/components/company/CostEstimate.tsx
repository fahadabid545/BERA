export type Used = { used: number; limit: number | null };
export type Estimate = {
  cvs: number;
  estimated_cost: string;
  limits: { cvs_this_month: Used; cvs_in_project: Used };
  blocked: boolean;
  message: string;
};

/** What processing the held CVs would take: how many, the approximate cost and the limits. */
export function CostEstimate({ estimate }: { estimate: Estimate }) {
  return (
    <>
      <ul className="cost-estimate" aria-label="Cost estimate">
        <li>CVs: {estimate.cvs}</li>
        <li>Approximate cost: ${estimate.estimated_cost}</li>
        <li>
          CVs this month: {estimate.limits.cvs_this_month.used} of{" "}
          {estimate.limits.cvs_this_month.limit ?? "no limit"}
        </li>
        <li>
          CVs in this project: {estimate.limits.cvs_in_project.used} of{" "}
          {estimate.limits.cvs_in_project.limit ?? "no limit"}
        </li>
      </ul>
      {estimate.blocked && (
        <p className="ui-error" role="alert">
          {estimate.message}
        </p>
      )}
    </>
  );
}
