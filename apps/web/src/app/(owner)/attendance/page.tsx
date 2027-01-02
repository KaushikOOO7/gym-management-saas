"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { QrCode, UserCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function AttendancePage() {
  const qc = useQueryClient();
  const [qrToken, setQrToken] = useState("");
  const [memberId, setMemberId] = useState("");
  const [feedback, setFeedback] = useState("");

  const trainer = qc.getQueryData<{viewer: {role: string}}>(["gym-profile"])?.viewer.role === "TRAINER";
  const [search, setSearch] = useState("");
  const members = useQuery({
    queryKey: ["member-options", search],
    enabled: !trainer,
    queryFn: () => apiFetch<{data: {id: string; name: string; phone: string}[]}>("/api/members?search=" + encodeURIComponent(search))
  });
  const { data, error, isLoading } = useQuery({
    queryKey: ["attendance"],
    queryFn: () => apiFetch<{ data: { records: any[] } }>("/api/attendance")
  });

  const scanMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/attendance/scan", {
        method: "POST",
        body: JSON.stringify({ token: qrToken.trim() })
      }),
    onSuccess: (res: any) => {
      setFeedback(res?.message || "QR check-in recorded.");
      setQrToken("");
      qc.invalidateQueries();
    },
    onError: (e: any) => setFeedback(e?.message || "QR check-in failed.")
  });

  const manualMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/attendance/manual", {
        method: "POST",
        body: JSON.stringify({ memberId: memberId.trim() })
      }),
    onSuccess: (res: any) => {
      setFeedback(res?.message || "Manual check-in recorded.");
      setMemberId("");
      qc.invalidateQueries();
    },
    onError: (e: any) => setFeedback(e?.message || "Manual check-in failed.")
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="gf-card bg-[#AFE1FF] p-5">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold">
            <QrCode className="h-5 w-5" />
            Scan Member QR Pass
          </h2>
          <div className="flex gap-2">
            <input
              value={qrToken}
              onChange={(e) => setQrToken(e.target.value)}
              placeholder="Scan or paste a pass" onKeyDown={event => { if (event.key === "Enter" && qrToken && !scanMutation.isPending) scanMutation.mutate(); }}
              className="min-w-0 flex-1 rounded-xl border-2 border-[#101329] bg-white px-3 py-2 text-sm font-semibold"
            />
            <button
              onClick={() => scanMutation.mutate()}
              className="gf-btn bg-[#3838F5] px-4 py-2 text-sm font-bold text-white"
            >
              Check In
            </button>
          </div>
        </div>

        {!trainer && <div className="gf-card bg-[#A1EAD2] p-5">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold">
            <UserCheck className="h-5 w-5" />
            Manual Check-In
          </h2>
          <input className="gf-field mb-3 w-full" placeholder="Find by name or phone" value={search} onChange={e => { setSearch(e.target.value); setMemberId(""); }} />
          <div className="flex gap-2">
            <select className="gf-field min-w-0 flex-1" aria-label="Member" value={memberId} onChange={e => setMemberId(e.target.value)}>
              <option value="">Select member</option>
              {members.data?.data.map(m => <option value={m.id} key={m.id}>{m.name} · {m.phone}</option>)}
            </select>
            <button
              disabled={!memberId || manualMutation.isPending}
              onClick={() => manualMutation.mutate()}
              className="gf-btn bg-[#101329] px-4 py-2 text-sm font-bold text-white"
            >
              Record
            </button>
          </div>
        </div>}
      </div>
      {(error || members.error) && <p role="alert">{(error || members.error)?.message}</p>}

      {feedback && (
        <div className="gf-card bg-[#FFD76A] px-4 py-3 text-sm font-bold">{feedback}</div>
      )}

      <div className="gf-card overflow-x-auto bg-white p-5">
        <h2 className="mb-3 text-lg font-extrabold">Recent Check-Ins</h2>
        {isLoading && <p>Loading attendance…</p>}
        {data && !data.data.records.length && <p>No check-ins yet.</p>}
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b-2 border-[#101329] text-xs font-extrabold uppercase text-[#5B607A]">
              <th className="p-2.5">Member</th>
              <th className="p-2.5">Method</th>
              <th className="p-2.5">Time</th>
            </tr>
          </thead>
          <tbody>
            {(data?.data?.records || []).map((r) => (
              <tr key={r.id} className="border-b border-[#101329]/10 font-semibold">
                <td className="p-2.5 font-bold">{r.member?.name || r.memberId}</td>
                <td className="p-2.5">{r.method}</td>
                <td className="p-2.5 text-xs">{new Date(r.checkIn).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
