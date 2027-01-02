"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Play, Zap } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function AutomationPage() {
  const qc = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ["automations"],
    queryFn: () => apiFetch<{ data: any }>("/api/automations")
  });

  const toggleMutation = useMutation({
    mutationFn: ({ workflowKey, enabled }: { workflowKey: string; enabled: boolean }) =>
      apiFetch(`/api/automations/${workflowKey}`, {
        method: "PUT",
        body: JSON.stringify({ enabled })
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations"] })
  });

  const runMutation = useMutation({
    mutationFn: (workflowKey: string) =>
      apiFetch(`/api/automations/${workflowKey}/run`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automations"] })
  });

  if (error) return <p role="alert">{error.message}</p>;
  if (isLoading) return <p>Loading workflows…</p>;
  const workflows = data?.data?.workflows || [];
  const deliveryStats = data?.data?.deliveryStats || { PENDING: 0, SENT: 0, FAILED: 0 };

  return (
    <div className="space-y-6">
      {(runMutation.error || toggleMutation.error) && <p className="gf-card bg-[#FFADAD] p-4" role="alert">{(runMutation.error || toggleMutation.error)?.message}</p>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="gf-card bg-[#FFD76A] p-4">
          <p className="text-xs font-extrabold uppercase">Outbox Pending</p>
          <p className="text-2xl font-extrabold">{deliveryStats.PENDING}</p>
        </div>
        <div className="gf-card bg-[#A1EAD2] p-4">
          <p className="text-xs font-extrabold uppercase">Provider accepted</p>
          <p className="text-2xl font-extrabold">{deliveryStats.SENT}</p>
        </div>
        <div className="gf-card bg-[#FFADAD] p-4">
          <p className="text-xs font-extrabold uppercase">Failed</p>
          <p className="text-2xl font-extrabold">{deliveryStats.FAILED}</p>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm font-semibold">Loading workflows...</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {workflows.map((wf: any) => (
            <div key={wf.workflowKey} className="gf-card bg-white p-5">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Zap className="h-5 w-5 text-[#3838F5]" />
                  <h3 className="text-base font-extrabold">{wf.name}</h3>
                </div>
                <button
                  onClick={() => toggleMutation.mutate({ workflowKey: wf.workflowKey, enabled: !wf.enabled })}
                  className={`rounded-full border-2 border-[#101329] px-3 py-0.5 text-xs font-extrabold ${
                    wf.enabled ? "bg-[#A1EAD2]" : "bg-[#E8EDF7]"
                  }`}
                >
                  {wf.enabled ? "ENABLED" : "PAUSED"}
                </button>
              </div>
              <p className="mb-4 text-sm text-[#5B607A]">{wf.description}</p>
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>
                  {wf.lastExecution?.status} {wf.lastExecution ? new Date(wf.lastExecution.executedAt).toLocaleString() : "No runs yet"}
                </span>
                {["MEMBERSHIP_EXPIRY_REMINDER", "PAYMENT_PENDING_REMINDER", "DAILY_OWNER_REPORT"].includes(wf.workflowKey) && (
                  <button
                    disabled={!wf.enabled || runMutation.isPending}
                    onClick={() => runMutation.mutate(wf.workflowKey)}
                    className="gf-btn flex items-center gap-1 bg-[#C8C1FF] px-3 py-1.5 text-xs font-bold"
                  >
                    <Play className="h-3 w-3" />
                    Run Now
                  </button>
                )}
              </div>
              {wf.lastExecution?.errorMessage && <p className="mt-2 text-sm text-red-800">{wf.lastExecution.errorMessage}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
