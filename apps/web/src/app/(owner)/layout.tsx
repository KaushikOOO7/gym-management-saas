"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, getAuthToken } from "@/lib/api";
import { OwnerSidebar, canView } from "@/components/OwnerSidebar";
import { OwnerHeader } from "@/components/OwnerHeader";

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getAuthToken()) {
      router.replace("/login");
    } else {
      setReady(true);
    }
  }, [router]);

  const { data: gymData, error, refetch } = useQuery({
    queryKey: ["gym-profile"],
    queryFn: () => apiFetch<{ data: { name: string }; viewer: { name: string; role: string } }>("/api/gyms/profile"),
    enabled: ready
  });

  if (error) return <div className="gf-card m-8 bg-white p-6" role="alert">{error.message}
    <button className="gf-btn ml-4 px-4 py-2" onClick={() => refetch()}>Retry</button>
    <a href="/login" className="ml-4 underline">Sign in</a></div>;

  if (!ready || !gymData) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#E8EDF7]">
        <div className="gf-card bg-white px-6 py-4 text-sm font-bold">Loading GymFlow...</div>
      </div>
    );
  }

  const { role, name } = gymData.viewer;
  return (
    <div className="flex min-h-screen bg-[#E8EDF7]">
      <OwnerSidebar ownerName={name} role={role} />
      <main className="min-w-0 flex-1 p-4 pt-16 sm:px-6 lg:p-8">
        <OwnerHeader role={role} ownerName={name} gymName={gymData?.data?.name || "GymFlow"} />
        {canView(role, path) ? children : <p role="alert">Your role does not have access to this page.</p>}
      </main>
    </div>
  );
}
