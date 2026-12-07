"use client";
import { useEffect } from "react";
import { useRouter } from "next/router";
import { useAuth } from "@/lib/auth";

/**
 * Auth guard for full-screen gate kiosks. Keeps the sign-in / password-change
 * redirects but drops the sidebar, top bar and footer so scanners get the whole
 * screen for scanning.
 */
export default function KioskShell({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user } = useAuth();
  const router = useRouter();
  const pathname = router.pathname;

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (user?.must_change_password && pathname !== "/profile/change-password") {
      router.replace("/profile/change-password");
      return;
    }
    if (!user?.organization_id && pathname !== "/profile") {
      router.replace("/profile");
      return;
    }
  }, [isAuthenticated, isLoading, user, pathname, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy-950">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-gold-400 border-t-transparent" />
      </div>
    );
  }
  if (!isAuthenticated) return null;
  return <>{children}</>;
}
