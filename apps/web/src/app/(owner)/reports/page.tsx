"use client";

import { useQuery, useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { apiFetch, downloadFile } from "@/lib/api";

export default function ReportsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["report-summary"],
    queryFn: () => apiFetch<{ data: any }>("/api/dashboard/reports/summary")
  });

  const download = useMutation({
    mutationFn: () => downloadFile("/api/dashboard/reports/payments.csv", "gymflow-payments.csv")
  });
  if (error) return <p role="alert">{error.message}</p>;

  const summary = data?.data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-extrabold">30-Day Gym Report</h2>
        <button
          onClick={() => download.mutate()} disabled={download.isPending}
          className="gf-btn flex items-center gap-2 bg-[#3838F5] px-4 py-2 text-sm font-bold text-white"
        >
          <Download className="h-4 w-4" />
          Export all payments
        </button>
      </div>

      {download.error && <p role="alert">{download.error.message}</p>}
      {isLoading || !summary ? (
        <p className="text-sm font-semibold">Generating report...</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="gf-card bg-[#A1EAD2] p-5">
            <p className="text-xs font-extrabold uppercase">Verified Revenue</p>
            <p className="mt-1 text-2xl font-extrabold">₹{Number(summary.verifiedRevenue).toLocaleString("en-IN")}</p>
          </div>
          <div className="gf-card bg-[#C8C1FF] p-5">
            <p className="text-xs font-extrabold uppercase">New Members</p>
            <p className="mt-1 text-2xl font-extrabold">{summary.newMembers}</p>
          </div>
          <div className="gf-card bg-[#FFD76A] p-5">
            <p className="text-xs font-extrabold uppercase">Attendance Check-Ins</p>
            <p className="mt-1 text-2xl font-extrabold">{summary.attendanceCheckIns}</p>
          </div>
          <div className="gf-card bg-[#AFE1FF] p-5">
            <p className="text-xs font-extrabold uppercase">Paid / Pending</p>
            <p className="mt-1 text-2xl font-extrabold">
              {summary.paidPayments} / {summary.pendingPayments}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
