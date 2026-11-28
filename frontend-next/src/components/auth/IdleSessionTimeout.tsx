"use client";
// ==============================================================================
// Idle session timeout — logs the user out after a period of inactivity so a
// forgotten session can't stay open (e.g. overnight). After expiry the user
// must sign in again (identity confirmation) on the login page, which shows a
// "session expired" notice.
//
// Timeout is configurable via NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES (default 2) or
// the system setting `idle_timeout_minutes` (which takes precedence).
// ==============================================================================
import { useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import api from "@/lib/api";

const DEFAULT_IDLE_MINUTES = 2;
const CHECK_INTERVAL_MS = 15_000;

export default function IdleSessionTimeout() {
  const { isAuthenticated, logout, user } = useAuth();
  const router = useRouter();

  const { data: settings } = useQuery({
    queryKey: ["public-settings"],
    queryFn: async () => (await api.get("/settings/public")).data.data,
    enabled: isAuthenticated,
  });

  const lastActivity = useRef<number>(Date.now());
  const timeoutMs = useMemo(() => {
    const configured = Number(settings?.idle_timeout_minutes);
    const minutes = Number.isFinite(configured) && configured >= 1
      ? configured
      : parseInt(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES ?? "", 10) || DEFAULT_IDLE_MINUTES;
    return minutes * 60_000;
  }, [settings?.idle_timeout_minutes]);

  useEffect(() => {
    if (!isAuthenticated) return;
    // Scanner attendants work at the gate — never log them out for inactivity.
    if (user?.role === "scanner_attendant") return;

    const bump = () => {
      lastActivity.current = Date.now();
    };

    // Any user interaction resets the idle clock.
    const events: (keyof WindowEventMap)[] = [
      "pointerdown",
      "keydown",
      "mousemove",
      "touchstart",
      "scroll",
    ];
    events.forEach((event) => window.addEventListener(event, bump, { passive: true }));

    const expire = () => {
      // Never expire while the user is already on the login page.
      if (router.pathname === "/login") return;
      try {
        localStorage.setItem("session_expired", "idle");
      } catch {
        /* storage unavailable — proceed anyway */
      }
      logout();
    };

    const check = () => {
      if (Date.now() - lastActivity.current >= timeoutMs) {
        expire();
      }
    };

    // Periodic check (also covers throttled background tabs).
    const interval = window.setInterval(check, CHECK_INTERVAL_MS);

    // When the tab becomes visible again, expire immediately if idle long enough.
    const onVisibility = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      events.forEach((event) => window.removeEventListener(event, bump));
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isAuthenticated, router.pathname, logout, user?.role, timeoutMs]);

  return null;
}