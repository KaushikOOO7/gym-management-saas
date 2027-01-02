"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  UserCog,
  CreditCard,
  Award,
  QrCode,
  Zap,
  BarChart3,
  Settings,
  LogOut,
  Dumbbell,
  Menu,
  X
} from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { setAuthToken } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/members", label: "Members", icon: Users },
  { href: "/memberships", label: "Memberships", icon: Award },
  { href: "/payments", label: "Payments", icon: CreditCard },
  { href: "/attendance", label: "Attendance", icon: QrCode },
  { href: "/automation", label: "Automation", icon: Zap },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/staff", label: "Staff", icon: UserCog },
  { href: "/settings", label: "Settings", icon: Settings }
];

export function canView(role: string, path: string) {
  if (role === "TRAINER") return path === "/attendance";
  if (role === "STAFF") return ["/dashboard", "/members", "/payments", "/attendance"].includes(path);
  return role === "OWNER" || role === "MANAGER";
}

export function OwnerSidebar({ ownerName, role }: { ownerName: string; role: string }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = () => {
    setAuthToken(null);
    window.location.replace("/login");
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto bg-[#101329] p-5 text-white">
      <div>
        <div className="mb-8 flex items-center gap-3 px-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#3838F5] border-2 border-white/20">
            <Dumbbell className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-extrabold tracking-tight">GymFlow</span>
        </div>

        <nav className="space-y-1.5" aria-label="Main navigation">
          {NAV_ITEMS.filter(item => canView(role, item.href)).map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                  active ? "text-white" : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="owner-sidebar-active"
                    className="absolute inset-0 rounded-xl bg-[#3838F5]"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  />
                )}
                <Icon className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/10 pt-4">
        <div className="mb-3 flex items-center gap-3 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#C8C1FF] font-bold text-[#101329]">
            {ownerName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white">{ownerName}</p>
            <p className="text-xs text-slate-400">{role}</p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        aria-label="Open navigation"
        onClick={() => setMobileOpen(true)}
        className="fixed left-4 top-4 z-40 rounded-xl border-2 border-[#101329] bg-white p-2 shadow-[2px_2px_0px_#101329] lg:hidden"
      >
        <Menu className="h-5 w-5 text-[#101329]" />
      </button>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64">{navContent}</div>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-black/40"
          >
            <X className="ml-4 mt-4 h-6 w-6 text-white" />
          </button>
        </div>
      )}

      <aside className="hidden w-64 shrink-0 lg:block">{navContent}</aside>
    </>
  );
}
