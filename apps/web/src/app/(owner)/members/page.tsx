"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function MembersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["members", search, page],
    queryFn: () => apiFetch<{ data: any[]; pagination: { totalPages: number } }>(`/api/members?search=${encodeURIComponent(search)}&page=${page}`)
  });

  const createMutation = useMutation({
    mutationFn: (payload: { name: string; phone: string; email?: string }) =>
      apiFetch("/api/members", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members"] });
      setSearch(""); setPage(1);
      setShowAdd(false);
      setName("");
      setPhone("");
      setEmail("");
      setErr("");
    },
    onError: (e: any) => setErr(e?.message || "Failed to add member.")
  });

  const members = data?.data || [];
  const viewer = qc.getQueryData<{ viewer: { role: string } }>(["gym-profile"])?.viewer;
  const enable = useMutation({
    mutationFn: async ({ id, form }: { id: string; form: HTMLFormElement }) => {
      await apiFetch("/api/members/" + id + "/login", {
        method: "POST", body: JSON.stringify({ password: new FormData(form).get("password") })
      });
      form.reset();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["members"] })
  });
  if (error) return <p role="alert">{error.message}</p>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 rounded-xl border-2 border-[#101329] bg-white px-3.5 py-2">
          <Search className="h-4 w-4 text-[#5B607A]" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Filter members..."
            className="text-sm font-semibold outline-none"
          />
        </div>
        <button
          onClick={() => setShowAdd((v) => !v)}
          className="gf-btn flex items-center gap-2 bg-[#3838F5] px-4 py-2.5 text-sm font-bold text-white"
        >
          <UserPlus className="h-4 w-4" />
          Add Member
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate({ name, phone, email: email || undefined });
          }}
          className="gf-card grid grid-cols-1 gap-3 bg-[#C8C1FF] p-5 sm:grid-cols-4"
        >
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full Name"
            className="rounded-xl border-2 border-[#101329] bg-white px-3 py-2 text-sm font-semibold"
          />
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone (e.g. 9876543210)"
            className="rounded-xl border-2 border-[#101329] bg-white px-3 py-2 text-sm font-semibold"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email (optional)"
            className="rounded-xl border-2 border-[#101329] bg-white px-3 py-2 text-sm font-semibold"
          />
          <button type="submit" disabled={createMutation.isPending} className="gf-btn bg-[#101329] px-4 py-2 text-sm font-bold text-white">
            {createMutation.isPending ? "Saving..." : "Save Member"}
          </button>
          {err && <p className="col-span-full text-sm font-bold text-red-900">{err}</p>}
        </form>
      )}

      <div className="gf-card overflow-x-auto bg-white p-4">
        {isLoading ? (
          <p className="p-4 text-sm font-semibold">Loading members...</p>
        ) : members.length === 0 ? (
          <p className="p-6 text-center text-sm font-semibold text-[#5B607A]">No members found.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b-2 border-[#101329] text-xs font-extrabold uppercase text-[#5B607A]">
                <th className="p-3">Name</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Email</th>
                <th className="p-3">Joined</th>
                <th className="p-3">Mobile access</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="border-b border-[#101329]/10 font-semibold">
                  <td className="p-3 font-bold">{m.name}</td>
                  <td className="p-3">{m.phone}</td>
                  <td className="p-3 text-[#5B607A]">{m.email || "—"}</td>
                  <td className="p-3 text-xs">{new Date(m.createdAt).toLocaleDateString()}</td>
                  <td className="p-3">
                    {m.userId ? "Enabled" : !m.email ? "Email required" : viewer?.role === "STAFF" ? "Not enabled" :
                      <details>
                        <summary className="cursor-pointer text-[#3838F5]">Enable login</summary>
                        <form className="mt-2 flex gap-2" onSubmit={event => {
                          event.preventDefault();
                          enable.mutate({ id: m.id, form: event.currentTarget });
                        }}>
                          <input name="password" required minLength={12} type="password" autoComplete="new-password" placeholder="Member password (12+)" className="gf-field w-52" />
                          <button disabled={enable.isPending} className="gf-btn bg-[#A1EAD2] px-3">Enable</button>
                        </form>
                        {enable.error && enable.variables?.id === m.id && <p role="alert">{enable.error.message}</p>}
                      </details>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {(data?.pagination.totalPages ?? 0) > 1 && <div className="flex gap-4">
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>{page} / {data?.pagination.totalPages}</span>
        <button disabled={page === data?.pagination.totalPages} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </div>
  );
}
