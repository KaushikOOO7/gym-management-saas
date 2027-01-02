"use client";

import { Search, Bell, Calendar } from "lucide-react";
import { useEffect, useState } from "react";
import { apiFetch, downloadFile } from "@/lib/api";
import Link from "next/link";

export function OwnerHeader({
  role,
  greeting = "Welcome back",
  ownerName = "Owner",
  gymName = "Your Gym"
}: {
  role: string;
  greeting?: string;
  ownerName?: string;
  gymName?: string;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ members: any[]; payments: any[]; receipts: any[] }>({
    members: [],
    payments: [],
    receipts: []
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSearchOpen(false);
      if (role !== "TRAINER" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [role]);

  useEffect(() => {
    setError("");
    if (query.trim().length < 2) {
      setResults({ members: [], payments: [], receipts: [] });
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(() => {
      apiFetch(`/api/dashboard/search?q=${encodeURIComponent(query.trim())}`, { signal: abort.signal })
        .then((res) => setResults(res.data || { members: [], payments: [], receipts: [] }))
        .catch(() => { if (!abort.signal.aborted) setError("Could not load search results."); });
    }, 250);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [query]);

  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  });

  return (
    <>
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#5B607A]">{gymName}</p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#101329] sm:text-4xl">
            {greeting}, {ownerName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {role !== "TRAINER" && <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="gf-btn flex items-center gap-2 bg-white px-3.5 py-2 text-sm font-semibold text-[#101329]"
          >
            <Search className="h-4 w-4" />
            <span>Search</span>
            <kbd className="rounded bg-[#E8EDF7] px-1.5 py-0.5 text-xs font-bold">Ctrl K</kbd>
          </button>}

          <div className="gf-btn flex items-center gap-2 bg-white px-3.5 py-2 text-sm font-semibold text-[#101329]">
            <Calendar className="h-4 w-4 text-[#3838F5]" />
            <span>{todayLabel}</span>
          </div>

          {["OWNER","MANAGER"].includes(role) && <Link
            href="/automation"
            aria-label="Notifications and automations"
            className="gf-btn relative flex h-10 w-10 items-center justify-center bg-[#C8C1FF]"
          >
            <Bell className="h-4 w-4 text-[#101329]" />
          </Link>}
        </div>
      </header>

      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-20">
          <div className="gf-card w-full max-w-lg bg-white p-5">
            <div className="mb-4 flex items-center gap-2 border-b-2 border-[#101329] pb-3">
              <Search className="h-5 w-5 text-[#3838F5]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search members, payments, receipts..."
                className="w-full text-sm font-semibold outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded-lg bg-[#E8EDF7] px-2 py-1 text-xs font-bold"
              >
                ESC
              </button>
            </div>

            <div className="max-h-72 space-y-3 overflow-y-auto text-sm">
              {results.members.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-bold uppercase text-[#5B607A]">Members</p>
                  {results.members.map((m) => (
                    <Link
                      key={m.id}
                      href="/members"
                      onClick={() => setSearchOpen(false)}
                      className="block rounded-lg px-2 py-1.5 font-semibold hover:bg-[#E8EDF7]"
                    >
                      {m.name} · {m.phone}
                    </Link>
                  ))}
                </div>
              )}
              {results.payments.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-bold uppercase text-[#5B607A]">Payments</p>
                  {results.payments.map((p) => (
                    <Link
                      key={p.id}
                      href="/payments"
                      onClick={() => setSearchOpen(false)}
                      className="block rounded-lg px-2 py-1.5 font-semibold hover:bg-[#E8EDF7]"
                    >
                      ₹{Number(p.amount)} · {p.membership?.member?.name || "Member"} ({p.status})
                    </Link>
                  ))}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
              {results.receipts.map(receipt => <button key={receipt.id} className="block p-2 font-bold text-[#3838F5]"
                onClick={() => downloadFile("/api/receipts/" + receipt.id + "/pdf", "receipt.pdf").catch(() => setError("Could not download receipt."))}>
                {receipt.receiptNumber} · Download PDF
              </button>)}
              {!error && !results.receipts.length && results.members.length === 0 && results.payments.length === 0 && (
                <p className="py-4 text-center text-[#5B607A]">
                  {query.length < 2 ? "Type at least 2 characters to search." : "No matching records."}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
