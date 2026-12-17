"use client";

import { useCallback, useEffect, useState } from "react";

import { Button, Dialog, Input, Select, Table, Tag } from "@/components/ui";
import { getJson, postJson, type ApiError } from "@/lib/api";

type Plan = { id: number; name: string; status: string };
type TrialRequestRow = {
  id: string;
  status: "pending" | "approved" | "declined";
  company_name: string;
  account_type: "business" | "personal";
  country: string;
  owner_name: string;
  created_at: string;
};

const REQUESTS = "/api/admin/trials/requests/";
const STATUS_TEXT = { pending: "Pending", approved: "Approved", declined: "Declined" };
const TYPE_TEXT = { business: "Business", personal: "Personal" };
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** Requests for a free trial from the pricing page. Approving asks for the plan, days and CV
 * limit and starts the trial; declining only closes the request. */
export function AdminTrialRequests() {
  const [rows, setRows] = useState<TrialRequestRow[] | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [approving, setApproving] = useState<TrialRequestRow | null>(null);
  const [declining, setDeclining] = useState<TrialRequestRow | null>(null);
  const [plan, setPlan] = useState("");
  const [days, setDays] = useState("");
  const [cvs, setCvs] = useState("");
  const [error, setError] = useState<ApiError | null>(null);

  const load = useCallback(async () => {
    const [list, planList] = await Promise.all([
      getJson<{ requests: TrialRequestRow[] }>(REQUESTS),
      getJson<Plan[]>("/api/admin/plans/"),
    ]);
    if (!list.ok) return setError(list.error);
    setRows(list.data.requests);
    if (planList.ok) setPlans(planList.data.filter((item) => item.status === "active"));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function approve() {
    if (!approving) return;
    setError(null);
    const result = await postJson(`${REQUESTS}${approving.id}/approve/`, {
      plan_id: Number(plan || plans[0]?.id),
      days: Number(days),
      cv_limit: Number(cvs),
    });
    if (!result.ok) return setError(result.error);
    setApproving(null);
    setDays("");
    setCvs("");
    await load();
  }

  async function decline() {
    if (!declining) return;
    setError(null);
    const result = await postJson(`${REQUESTS}${declining.id}/decline/`, {});
    if (!result.ok) return setError(result.error);
    setDeclining(null);
    await load();
  }

  if (!rows) {
    return error ? (
      <p className="ui-error" role="alert">
        {error.message}
      </p>
    ) : null;
  }
  const fields = error?.fields ?? {};
  return (
    <div className="page-stack">
      <Table label="Trial requests">
        <thead>
          <tr>
            <th>Company</th>
            <th>Type</th>
            <th>Owner</th>
            <th>Country</th>
            <th>Requested</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.company_name}</td>
              <td>{TYPE_TEXT[row.account_type]}</td>
              <td>{row.owner_name}</td>
              <td>{row.country}</td>
              <td>{day(row.created_at)}</td>
              <td>
                <Tag variant={row.status === "pending" ? "success" : "neutral"}>
                  {STATUS_TEXT[row.status]}
                </Tag>
              </td>
              <td>
                {row.status === "pending" && (
                  <>
                    <Button
                      variant="secondary"
                      aria-label={`Approve ${row.company_name}`}
                      onClick={() => setApproving(row)}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={`Decline ${row.company_name}`}
                      onClick={() => setDeclining(row)}
                    >
                      Decline
                    </Button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      {error && (
        <p className="ui-error" role="alert">
          {error.message}
        </p>
      )}
      <Dialog
        open={approving !== null}
        onOpenChange={(open) => !open && setApproving(null)}
        title="Approve free trial"
        confirmLabel="Start trial"
        onConfirm={() => void approve()}
      >
        <Select
          label="Plan"
          options={plans.map((item) => ({ value: String(item.id), label: item.name }))}
          value={plan || String(plans[0]?.id ?? "")}
          error={fields.plan_id}
          onChange={(event) => setPlan(event.target.value)}
        />
        <Input
          label="Days"
          inputMode="numeric"
          value={days}
          error={fields.days}
          onChange={(event) => setDays(event.target.value)}
        />
        <Input
          label="CVs"
          inputMode="numeric"
          value={cvs}
          error={fields.cv_limit}
          onChange={(event) => setCvs(event.target.value)}
        />
      </Dialog>
      <Dialog
        open={declining !== null}
        onOpenChange={(open) => !open && setDeclining(null)}
        title="Decline free trial"
        confirmLabel="Decline"
        onConfirm={() => void decline()}
      />
    </div>
  );
}
