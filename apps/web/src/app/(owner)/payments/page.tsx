"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, XCircle } from "lucide-react";
import { apiFetch, downloadFile } from "@/lib/api";

export default function PaymentsPage() {
  const qc = useQueryClient();
  const [utrByPayment, setUtrByPayment] = useState<Record<string, string>>({});

  const { data, isLoading, error } = useQuery({
    queryKey: ["payments"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/payments")
  });

  const verifyMutation = useMutation({
    mutationFn: ({ id, transactionId }: { id: string; transactionId: string }) =>
      apiFetch(`/api/payments/${id}/verify`, {
        method: "POST",
        body: JSON.stringify({ transactionReference: transactionId })
      }),
    onSuccess: () => qc.invalidateQueries()
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/payments/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: "Rejected by owner during reconciliation" })
      }),
    onSuccess: () => qc.invalidateQueries()
  });

  const download = useMutation({ mutationFn: (id: string) => downloadFile("/api/receipts/" + id + "/pdf", "receipt.pdf") });
  const problem = error || verifyMutation.error || rejectMutation.error || download.error;
  return (
    <div className="gf-card overflow-x-auto bg-white p-5">
      <h2 className="mb-4 text-xl font-extrabold">Payments & Verification</h2>
      {problem && <p role="alert" className="mb-3 font-bold text-red-800">{problem.message}</p>}
      {data && !data.data.length && <p>No payments recorded yet.</p>}
      {isLoading ? (
        <p className="text-sm font-semibold">Loading payments...</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b-2 border-[#101329] text-xs font-extrabold uppercase text-[#5B607A]">
              <th className="p-3">Member</th>
              <th className="p-3">Amount</th>
              <th className="p-3">Method</th>
              <th className="p-3">Status</th>
              <th className="p-3">Action</th>
            </tr>
          </thead>
          <tbody>
            {(data?.data || []).map((p) => (
              <tr key={p.id} className="border-b border-[#101329]/10 font-semibold">
                <td className="p-3 font-bold">{p.membership?.member?.name || "Member"}</td>
                <td className="p-3 font-extrabold">₹{Number(p.amount)}</td>
                <td className="p-3">{p.paymentMethod || "Unspecified"}</td>
                <td className="p-3">
                  <span
                    className={`rounded-full border border-[#101329] px-2.5 py-0.5 text-xs font-extrabold ${
                      p.status === "PAID" ? "bg-[#A1EAD2]" : p.status === "PENDING" ? "bg-[#FFD76A]" : "bg-[#FFADAD]"
                    }`}
                  >
                    {p.status}
                  </span>
                </td>
                <td className="p-3">
                  {p.status === "PENDING" && p.paymentMethod !== "RAZORPAY" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={utrByPayment[p.id] || ""}
                        onChange={(e) => setUtrByPayment({ ...utrByPayment, [p.id]: e.target.value })}
                        placeholder="UTR / Ref"
                        className="w-32 rounded-lg border-2 border-[#101329] px-2 py-1 text-xs"
                      />
                      <button
                        disabled={!/^[A-Za-z0-9]{8,40}$/.test(utrByPayment[p.id]?.trim() || "") || verifyMutation.isPending}
                        onClick={() =>
                          verifyMutation.mutate({
                            id: p.id,
                            transactionId: utrByPayment[p.id].trim()
                          })
                        }
                        className="gf-btn flex items-center gap-1 bg-[#A1EAD2] px-2.5 py-1 text-xs font-bold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Verify
                      </button>
                      <button
                        onClick={() => rejectMutation.mutate(p.id)}
                        className="gf-btn flex items-center gap-1 bg-[#FFADAD] px-2.5 py-1 text-xs font-bold"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-[#5B607A]">{p.transactionId || (p.status === "PENDING" ? "Awaiting gateway" : "—")}
                      {p.receipt && <button className="ml-2 font-bold text-[#3838F5]" onClick={() => download.mutate(p.receipt.id)}>Receipt PDF</button>}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
