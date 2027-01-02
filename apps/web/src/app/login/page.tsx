"use client";

import { useState } from "react";
import { Dumbbell, ArrowRight } from "lucide-react";
import { motion } from "motion/react";
import { apiFetch, setAuthToken } from "@/lib/api";

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [gymName, setGymName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (mode === "register") {
        await apiFetch("/api/auth/register-owner", {
          method: "POST",
          body: JSON.stringify({ gymName, ownerName, email, password })
        });
      }
      const res = await apiFetch<{ data: { token: string; user: { role: string } } }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });
      setAuthToken(res.data.token);
      window.location.replace(res.data.user.role === "TRAINER" ? "/attendance" : "/dashboard");
    } catch (err: any) {
      setError(err?.message || "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E8EDF7] p-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="gf-card w-full max-w-md bg-white p-8"
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#101329] bg-[#3838F5] text-white">
            <Dumbbell className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-[#101329]">GymFlow</h1>
            <p className="text-xs font-semibold text-[#5B607A]">Owner Control Center</p>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-2 rounded-xl border-2 border-[#101329] bg-[#E8EDF7] p-1">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`rounded-lg py-2 text-sm font-bold ${
              mode === "login" ? "bg-[#101329] text-white" : "text-[#101329]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode("register")}
            className={`rounded-lg py-2 text-sm font-bold ${
              mode === "register" ? "bg-[#101329] text-white" : "text-[#101329]"
            }`}
          >
            Register Gym
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border-2 border-[#101329] bg-[#FFADAD] px-3 py-2 text-sm font-semibold text-[#101329]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-[#101329]">Gym Name</label>
                <input
                  required
                  value={gymName}
                  onChange={(e) => setGymName(e.target.value)}
                  placeholder="Iron Pulse Fitness"
                  className="w-full rounded-xl border-2 border-[#101329] px-3.5 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#3838F5]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-[#101329]">Owner Name</label>
                <input
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className="w-full rounded-xl border-2 border-[#101329] px-3.5 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#3838F5]"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-[#101329]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@gymflow.in"
              className="w-full rounded-xl border-2 border-[#101329] px-3.5 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#3838F5]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-[#101329]">Password</label>
            <input
              type="password"
              required
              minLength={mode === "register" ? 12 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full rounded-xl border-2 border-[#101329] px-3.5 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#3838F5]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="gf-btn flex w-full items-center justify-center gap-2 bg-[#3838F5] py-3 text-sm font-bold text-white disabled:opacity-60"
          >
            <span>{loading ? "Please wait..." : mode === "login" ? "Sign In to Dashboard" : "Create Gym & Continue"}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </motion.div>
    </div>
  );
}
