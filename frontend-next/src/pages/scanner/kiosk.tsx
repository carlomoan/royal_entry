"use client";
import { useEffect } from "react";
import { useRouter } from "next/router";

// Legacy entry point: scanner staff now land on their assigned events page.
export default function ScannerKioskRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/scanner/events");
  }, [router]);
  return null;
}
