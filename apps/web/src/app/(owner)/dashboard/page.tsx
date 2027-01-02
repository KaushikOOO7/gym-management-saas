"use client";

import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import Link from "next/link";
import {
  Users,
  IndianRupee,
  Award,
  Clock,
  AlertCircle,
  UserPlus,
  FileText,
  BarChart3
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell
} from "recharts";
import { apiFetch } from "@/lib/api";

export default function DashboardPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard-overview"],
    queryFn: () => apiFetch<{ data: any }>("/api/dashboard/overview")
  });

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="gf-card h-32 animate-pulse bg-white/70" />
        ))}
      </div>
    );
  }

  if (error || !data?.data) {
    return (
      <div className="gf-card bg-[#FFADAD] p-6">
        <p className="font-bold text-[#101329]">Unable to load dashboard metrics.</p>
        <button onClick={() => refetch()} className="gf-btn mt-3 bg-white px-4 py-2 text-sm font-bold">
          Retry
        </button>
      </div>
    );
  }

  const { kpis, analytics, expiringMemberships, pendingPayments, recentActivity } = data.data;

  const kpiCards = [
    {
      label: "Total Members",
      value: kpis.totalMembers,
      sub: kpis.memberChangePct !== null ? `${kpis.memberChangePct >= 0 ? "+" : ""}${kpis.memberChangePct}% vs last mo` : "Current total",
      bg: "bg-[#C8C1FF]",
      icon: Users
    },
    {
      label: "Monthly Revenue",
      value: `₹${Number(kpis.monthlyRevenue || 0).toLocaleString("en-IN")}`,
      sub: kpis.revenueChangePct !== null ? `${kpis.revenueChangePct >= 0 ? "+" : ""}${kpis.revenueChangePct}% vs last mo` : "Verified this month",
      bg: "bg-[#A1EAD2]",
      icon: IndianRupee
    },
    {
      label: "Active Memberships",
      value: kpis.activeMemberships,
      sub: "Valid today",
      bg: "bg-[#FFD76A]",
      icon: Award
    },
    {
      label: "Expiring Soon",
      value: kpis.expiringSoonCount,
      sub: "Within 7 days",
      bg: "bg-[#AFE1FF]",
      icon: Clock
    },
    {
      label: "Pending Payments",
      value: kpis.pendingPaymentsCount,
      sub: "Awaiting verification",
      bg: "bg-[#FFADAD]",
      icon: AlertCircle
    }
  ];

  const attendancePie = [
    { name: "Checked In", value: analytics.attendanceToday.checkedIn },
    {
      name: "Remaining",
      value: Math.max(0, analytics.attendanceToday.activeMembers - analytics.attendanceToday.checkedIn)
    }
  ];

  return (
    <div className="space-y-6">
      {/* 5 KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpiCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.06, duration: 0.3 }}
              className={`gf-card ${card.bg} p-5`}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#101329]/80">
                  {card.label}
                </span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-[#101329] bg-white">
                  <Icon className="h-4 w-4 text-[#101329]" />
                </div>
              </div>
              <p className="text-3xl font-extrabold text-[#101329]">{card.value}</p>
              <p className="mt-1 text-xs font-semibold text-[#101329]/75">{card.sub}</p>
            </motion.div>
          );
        })}
      </section>

      {/* 3 Analytics Panels */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="gf-card bg-white p-5">
          <h2 className="mb-4 text-lg font-extrabold text-[#101329]">Member Growth</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.memberGrowth}>
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#101329" }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#101329" }} />
                <Tooltip />
                <Bar dataKey="members" fill="#3838F5" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="gf-card bg-white p-5">
          <h2 className="mb-4 text-lg font-extrabold text-[#101329]">Attendance Today</h2>
          <div className="flex h-56 flex-col items-center justify-center">
            <div className="h-40 w-40">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={attendancePie}
                    innerRadius={48}
                    outerRadius={68}
                    dataKey="value"
                    stroke="#101329"
                    strokeWidth={2}
                  >
                    <Cell fill="#A1EAD2" />
                    <Cell fill="#E8EDF7" />
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <p className="text-sm font-extrabold text-[#101329]">
              {analytics.attendanceToday.checkedIn} / {analytics.attendanceToday.activeMembers} checked in ({analytics.attendanceToday.rate}%)
            </p>
          </div>
        </div>

        <div className="gf-card bg-white p-5">
          <h2 className="mb-4 text-lg font-extrabold text-[#101329]">Revenue Trend</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.revenueTrend}>
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#101329" }} />
                <YAxis tick={{ fontSize: 12, fill: "#101329" }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#101329"
                  strokeWidth={2.5}
                  fill="#C8C1FF"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Lower Panels */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="gf-card bg-white p-5">
          <h2 className="mb-4 text-lg font-extrabold text-[#101329]">Quick Actions</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Link href="/members" className="gf-btn flex items-center gap-2.5 bg-[#C8C1FF] p-3.5 text-sm font-bold">
              <UserPlus className="h-4 w-4" />
              Add Member
            </Link>
            <Link href="/payments" className="gf-btn flex items-center gap-2.5 bg-[#A1EAD2] p-3.5 text-sm font-bold">
              <FileText className="h-4 w-4" />
              Verify Payment
            </Link>
            <Link href="/reports" className="gf-btn flex items-center gap-2.5 bg-[#FFD76A] p-3.5 text-sm font-bold">
              <BarChart3 className="h-4 w-4" />
              View Reports
            </Link>
          </div>

          <h3 className="mb-3 mt-6 text-base font-extrabold text-[#101329]">Recent Activity</h3>
          <div className="space-y-2.5">
            {recentActivity.length === 0 ? (
              <p className="text-sm text-[#5B607A]">No recent activity recorded yet.</p>
            ) : (
              recentActivity.slice(0, 5).map((item: any) => (
                <div key={item.id} className="flex items-center justify-between rounded-xl border border-[#101329]/15 bg-[#E8EDF7]/50 px-3.5 py-2 text-sm">
                  <span className="font-semibold text-[#101329]">{item.title}</span>
                  <span className="text-xs font-semibold text-[#5B607A]">
                    {new Date(item.timestamp).toLocaleDateString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-5">
          <div className="gf-card bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#101329]">Expiring Memberships</h2>
              <Link href="/memberships" className="text-xs font-bold text-[#3838F5] underline">
                View all
              </Link>
            </div>
            {expiringMemberships.length === 0 ? (
              <p className="text-sm text-[#5B607A]">No memberships expiring in the next 7 days.</p>
            ) : (
              <div className="space-y-2">
                {expiringMemberships.slice(0, 4).map((m: any) => (
                  <div key={m.id} className="flex items-center justify-between rounded-xl bg-[#AFE1FF]/40 px-3 py-2 text-sm">
                    <span className="font-bold">{m.member?.name}</span>
                    <span className="text-xs font-semibold">
                      Ends {new Date(m.endDate).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="gf-card bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#101329]">Pending Payments</h2>
              <Link href="/payments" className="text-xs font-bold text-[#3838F5] underline">
                Review
              </Link>
            </div>
            {pendingPayments.length === 0 ? (
              <p className="text-sm text-[#5B607A]">All payments are settled.</p>
            ) : (
              <div className="space-y-2">
                {pendingPayments.slice(0, 4).map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between rounded-xl bg-[#FFADAD]/40 px-3 py-2 text-sm">
                    <span className="font-bold">{p.membership?.member?.name || "Member"}</span>
                    <span className="font-extrabold">₹{Number(p.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
