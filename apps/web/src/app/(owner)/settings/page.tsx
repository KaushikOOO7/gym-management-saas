"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

export default function SettingsPage() {
  const client = useQueryClient();
  const { data: gymData, error: gymError } = useQuery({
    queryKey: ["gym-profile"],
    queryFn: () => apiFetch<{ data: any; viewer: { role: string } }>("/api/gyms/profile")
  });
  const { data: payData, error: payError, isLoading } = useQuery({
    queryKey: ["payment-settings"],
    queryFn: () => apiFetch<{ data: any }>("/api/payment-settings")
  });

  const [phone, setPhone] = useState("");
  const [gymName, setGymName] = useState("");
  const [upiId, setUpiId] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    if (gymData?.data?.name) setGymName(gymData.data.name);
    setPhone(gymData?.data?.phone || "");
  }, [gymData]);
  useEffect(() => setUpiId(payData?.data?.upiId || ""), [payData]);

  const saveGym = useMutation({
    mutationFn: () =>
      apiFetch("/api/gyms/profile", {
        method: "PUT",
        body: JSON.stringify({ name: gymName, phone: phone || null })
      }),
    onMutate: () => setSavedMsg(""),
    onSuccess: () => { setSavedMsg("Gym profile saved."); client.invalidateQueries({ queryKey: ["gym-profile"] }); }
  });

  const saveUpi = useMutation({
    mutationFn: () =>
      apiFetch("/api/payment-settings", {
        method: "PUT",
        body: JSON.stringify({ upiId: upiId.trim() || null, upiEnabled: Boolean(upiId.trim()) })
      }),
    onMutate: () => setSavedMsg(""),
    onSuccess: () => { setSavedMsg("Payment settings saved."); client.invalidateQueries({ queryKey: ["payment-settings"] }); }
  });

  if (isLoading) return <p>Loading settings…</p>;
  const error = gymError || payError || saveGym.error || saveUpi.error;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="gf-card bg-white p-6">
        <h2 className="mb-4 text-lg font-extrabold">Gym Profile</h2>
        <div className="space-y-3">
          <input
            value={gymName}
            onChange={(e) => setGymName(e.target.value)}
            placeholder="Gym Name"
            className="w-full rounded-xl border-2 border-[#101329] px-3.5 py-2.5 text-sm font-semibold"
          />
          <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Owner WhatsApp phone with country code" type="tel" className="gf-field w-full" />
          <button disabled={gymData?.viewer.role !== "OWNER" || !gymName.trim() || saveGym.isPending} onClick={() => saveGym.mutate()} className="gf-btn bg-[#3838F5] px-4 py-2 text-sm font-bold text-white">
            Save Gym Profile
          </button>
        </div>
      </div>

      <div className="gf-card bg-white p-6">
        <h2 className="mb-4 text-lg font-extrabold">Per-Gym UPI Settings</h2>
        <div className="space-y-3">
          <input
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="yourgym@upi"
            className="w-full rounded-xl border-2 border-[#101329] px-3.5 py-2.5 text-sm font-semibold"
          />
          <button onClick={() => saveUpi.mutate()} className="gf-btn bg-[#A1EAD2] px-4 py-2 text-sm font-bold text-[#101329]">
            Save UPI Settings
          </button>
        </div>
      </div>

      {error && <p role="alert" className="col-span-full text-red-800">{error.message}</p>}
      {savedMsg && <div className="gf-card col-span-full bg-[#FFD76A] p-3 text-sm font-bold">{savedMsg}</div>}
    </div>
  );
}
