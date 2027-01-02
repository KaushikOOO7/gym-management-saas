"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

type Staff = { id: string; name: string; email: string; role: string };

export default function StaffPage() {
  const client = useQueryClient();
  const viewer = client.getQueryData<{ viewer: { role: string } }>(["gym-profile"])?.viewer;
  const staff = useQuery({
    queryKey: ["staff"],
    queryFn: () => apiFetch<{ data: Staff[] }>("/api/gyms/staff")
  });
  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) =>
      apiFetch("/api/gyms/staff/" + id, { method: "PATCH", body: JSON.stringify({ role }) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["staff"] })
  });
  const create = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const body = JSON.stringify(Object.fromEntries(new FormData(form)));
      await apiFetch("/api/gyms/staff", { method: "POST", body });
      form.reset();
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["staff"] })
  });

  return <div className="space-y-6">
    {viewer?.role === "OWNER" && <section className="gf-card bg-[#C8C1FF] p-5">
      <h2 className="mb-4 text-xl font-extrabold">Add staff</h2>
      <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={event => {
        event.preventDefault();
        create.mutate(event.currentTarget);
      }}>
        <input className="gf-field" name="name" placeholder="Staff name" required maxLength={120} />
        <input className="gf-field" name="email" placeholder="Work email" type="email" required />
        <input className="gf-field" name="password" placeholder="Password (12+ characters)" type="password" autoComplete="new-password" required minLength={12} />
        <select name="role" aria-label="Staff role" className="gf-field">
          <option value="STAFF">Staff</option><option value="MANAGER">Manager</option><option value="TRAINER">Trainer</option>
        </select>
        <button disabled={create.isPending} className="gf-btn bg-[#101329] p-2 text-sm font-bold text-white">Add staff member</button>
      </form>
      {create.error && <p role="alert" className="mt-2">{create.error.message}</p>}
    </section>}
    <section className="gf-card bg-white p-5">
      <h2 className="mb-3 text-xl font-extrabold">Your team</h2>
      {changeRole.error && <p role="alert">{changeRole.error.message}</p>}
      {staff.isLoading && <p>Loading staff…</p>}
      {staff.error && <p role="alert">{staff.error.message}</p>}
      {staff.data?.data.map(person => <div key={person.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-4">
        <div className="min-w-0"><p className="font-bold">{person.name}</p><p className="break-all text-sm">{person.email}</p></div>
        {viewer?.role === "OWNER" && person.role !== "OWNER" ?
          <select className="gf-field" aria-label={"Role for " + person.name} disabled={changeRole.isPending}
            value={person.role} onChange={event => changeRole.mutate({ id: person.id, role: event.target.value })}>
            <option value="STAFF">Staff</option><option value="MANAGER">Manager</option><option value="TRAINER">Trainer</option>
          </select> :
          <span className="rounded-full border-2 bg-[#A1EAD2] px-3 py-1 text-xs font-bold">{person.role}</span>}
      </div>)}
    </section>
  </div>;
}
