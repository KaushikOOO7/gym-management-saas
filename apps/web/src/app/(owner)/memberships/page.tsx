"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function MembershipsPage() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [duration, setDuration] = useState("1");
  const [price, setPrice] = useState("1500");

  const { data: plansData, error: planError, isLoading } = useQuery({
    queryKey: ["plans"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/membership-plans")
  });

  const { data: membershipsData, error: listError } = useQuery({
    queryKey: ["memberships"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/memberships")
  });

  const createPlan = useMutation({
    mutationFn: () =>
      apiFetch("/api/membership-plans", {
        method: "POST",
        body: JSON.stringify({ name, duration: Number(duration), price: Number(price) })
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["plans"] });
      setName("");
    }
  });

  const [search, setSearch] = useState("");
  const members = useQuery({
    queryKey: ["member-options", search],
    queryFn: () => apiFetch<{ data: { id: string; name: string; phone: string }[] }>("/api/members?search=" + encodeURIComponent(search))
  });
  const assign = useMutation({
    mutationFn: (form: HTMLFormElement) => apiFetch("/api/payments", {
      method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form)))
    }),
    onSuccess: () => qc.invalidateQueries()
  });
  const error = planError || listError || members.error || createPlan.error || assign.error;
  return (
    <div className="space-y-6">
      {isLoading && <p>Loading plans…</p>}
      {error && <p role="alert" className="gf-card bg-[#FFADAD] p-3 font-bold">{error.message}</p>}
      <div className="gf-card bg-[#FFD76A] p-5">
        <h2 className="mb-3 text-lg font-extrabold">Create Membership Plan · Duration in months</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createPlan.mutate();
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-4"
        >
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Plan Name (e.g. Monthly Pro)"
            className="rounded-xl border-2 border-[#101329] bg-white px-3 py-2 text-sm font-semibold"
          />
          <input
            required
            type="number"
            min={1}
            aria-label="Duration in months" max={120} title="Duration in months"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            placeholder="Duration (months)"
            className="rounded-xl border-2 border-[#101329] bg-white px-3 py-2 text-sm font-semibold"
          />
          <input
            required
            type="number"
            min={1}
            step="0.01" aria-label="Price in rupees"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="Price (INR)"
            className="rounded-xl border-2 border-[#101329] bg-white px-3 py-2 text-sm font-semibold"
          />
          <button type="submit" className="gf-btn flex items-center justify-center gap-2 bg-[#101329] px-4 py-2 text-sm font-bold text-white">
            <Plus className="h-4 w-4" />
            Add Plan
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {(plansData?.data || []).map((plan) => (
          <div key={plan.id} className="gf-card bg-white p-5">
            <p className="text-lg font-extrabold">{plan.name}</p>
            <p className="mt-1 text-2xl font-extrabold text-[#3838F5]">₹{Number(plan.price)}</p>
            <p className="text-xs font-semibold text-[#5B607A]">{plan.duration} month{plan.duration === 1 ? "" : "s"}</p>
          </div>
        ))}
      </div>

      {!!plansData?.data.length && <section className="gf-card bg-[#C8C1FF] p-5">
        <h2 className="mb-2 text-lg font-extrabold">Assign or renew a membership</h2>
        <p className="mb-4 text-sm">Access starts after payment verification. Renewals follow the current plan.</p>
        <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={event => {
          event.preventDefault();
          assign.mutate(event.currentTarget);
        }}>
          <input className="gf-field" placeholder="Find by name or phone" value={search} onChange={e => setSearch(e.target.value)} />
          <select key={search} name="memberId" aria-label="Member" className="gf-field" required defaultValue="">
            <option value="">Select member</option>
            {members.data?.data.map(m => <option key={m.id} value={m.id}>{m.name} · {m.phone}</option>)}
          </select>
          <select name="planId" aria-label="Plan" className="gf-field" required defaultValue="">
            <option value="">Select plan</option>
            {plansData.data.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · ₹{plan.price}</option>)}
          </select>
          <select name="paymentMethod" aria-label="Payment method" className="gf-field">
            <option value="CASH">Cash</option><option value="UPI">UPI</option>
          </select>
          <button disabled={assign.isPending} className="gf-btn bg-[#101329] p-2 text-sm font-bold text-white">Request payment</button>
        </form>
        {assign.isSuccess && <p role="status" className="mt-3 font-semibold">Payment pending. Verify the reference in Payments.</p>}
      </section>}
      <div className="gf-card overflow-x-auto bg-white p-5">
        <h2 className="mb-3 text-lg font-extrabold">Active & Recent Memberships</h2>
        {membershipsData && !membershipsData.data.length && <p>No memberships yet.</p>}
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b-2 border-[#101329] text-xs font-extrabold uppercase text-[#5B607A]">
              <th className="p-2.5">Member</th>
              <th className="p-2.5">Plan</th>
              <th className="p-2.5">Status</th>
              <th className="p-2.5">End Date</th>
            </tr>
          </thead>
          <tbody>
            {(membershipsData?.data || []).map((m) => (
              <tr key={m.id} className="border-b border-[#101329]/10 font-semibold">
                <td className="p-2.5 font-bold">{m.member?.name || m.memberId}</td>
                <td className="p-2.5">{m.plan?.name || m.planId}</td>
                <td className="p-2.5">
                  <span className="rounded-full border border-[#101329] bg-[#A1EAD2] px-2.5 py-0.5 text-xs font-extrabold">
                    {m.status}
                  </span>
                </td>
                <td className="p-2.5 text-xs">{new Date(m.endDate).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
