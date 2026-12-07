"use client";

// Gate kiosk / POS mode. Reuses the scanner endpoints and the offline scanner
// cache. Rendered full-screen by KioskShell (no sidebar or top bar).

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowLeft, Camera, CameraOff, CheckCircle2, Clock, LogOut, MapPin,
  Minus, Plus, QrCode, RefreshCw, Save, ScanLine, Search, ShieldCheck, UserPlus,
  Users, Wifi, WifiOff, XCircle,
} from "lucide-react";
import toast from "react-hot-toast";
import jsQR from "jsqr";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { flushQueue, getQueue, isOnline, type QueuedRequest } from "@/lib/offline";
import {
  findGuestByLink, getOfflineArrivals, isAlreadyArrivedOffline,
  markOfflineArrival, saveEventData,
} from "@/lib/scannerOffline";
import { Badge, Button, Input, Select, Textarea } from "@/components/ui";
import { cn } from "@/lib/utils";

type ScanStatus = "ok" | "duplicate" | "otp" | "error" | "used" | null;

type ScanResult = {
  status: ScanStatus;
  message: string;
  guestCategory?: string;
  tableNumber?: string;
  seatNumber?: string;
  partySize?: number;
  entriesUsed?: number;
  companyName?: string;
  packageName?: string;
  offline?: boolean;
};

type CheckInResponse = {
  guest_name?: string;
  guest_category?: string;
  table_number?: string;
  seat_number?: string;
  party_size?: number;
  entries_used?: number;
  company_name?: string;
  package_name?: string;
  welcome_message?: string;
};

type ScanStats = {
  total_guests: number;
  arrived: number;
  pending: number;
  arrival_rate_percent: number;
  timeline?: { hour: string; count: number }[];
};

type KioskGuest = {
  id: string;
  full_name: string;
  phone?: string | null;
  table_number?: string | null;
  guest_category?: string | null;
  party_size?: number;
  seat_number?: string | null;
};

type KioskInvitation = {
  id: string;
  guest_id: string;
  short_link: string;
  scan_payload?: string;
  status?: string;
  scan_count?: number;
};

type AttendanceReport = {
  verified: number;
  reconciled: number;
  walk_ins: number;
  headcounts: { gate: string; headcount: number; scans: number; gap: number; flagged: boolean }[];
  frozen: boolean;
};

type KioskGate = {
  id: string;
  name: string;
  zone: string | null;
  capacity: number | null;
  scans: number;
  occupancy_percent: number;
  is_open: boolean;
  notes: string | null;
};

type EdgeSyncResult = {
  batch_id?: string;
  accepted: number;
  duplicates: number;
  rejected: number;
};

type OfflineArrivalView = { short_link: string; guest_name: string; at: number };

function errorMessage(error: any, fallback: string): string {
  return error?.response?.data?.error?.message ?? error?.response?.data?.message ?? fallback;
}

function vibrate(pattern: number | number[]) {
  if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(pattern);
}

// Queued mutations store axios' serialized JSON body, so accept both shapes.
function parseQueuedData(data: unknown): Record<string, any> {
  if (typeof data === "string") {
    try {
      return JSON.parse(data) as Record<string, any>;
    } catch {
      return {};
    }
  }
  return data && typeof data === "object" ? (data as Record<string, any>) : {};
}

function isQueuedScan(req: QueuedRequest, eventId?: string): boolean {
  return (
    req.method.toUpperCase() === "POST" &&
    /\/scan$/.test(req.url) &&
    (!eventId || req.url.includes(`/events/${eventId}/scan`)) &&
    !!parseQueuedData(req.data).short_link
  );
}

function getKioskDeviceId(): string {
  if (typeof window === "undefined") return "kiosk-server";
  let deviceId = window.localStorage.getItem("royalentry_kiosk_device_id");
  if (!deviceId) {
    deviceId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `kiosk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem("royalentry_kiosk_device_id", deviceId);
  }
  return deviceId;
}

// QR payloads may be a URL or a plain code; compare against the short_link
// the backend would normalize the scan to.
function normalizeTicketCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed)) {
      const url = new URL(trimmed);
      const code =
        url.searchParams.get("code") ??
        url.searchParams.get("token") ??
        url.searchParams.get("short_link");
      if (code) return code;
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments.length) return segments[segments.length - 1];
    }
  } catch {
    // Fall through to the plain-code handling below.
  }
  return trimmed.split("?")[0].split("/").filter(Boolean).pop() ?? trimmed;
}

function KioskStat({
  label, value, tone,
}: {
  label: string;
  value: string | number;
  tone: "navy" | "green" | "gold";
}) {
  const tones = { navy: "text-white", green: "text-emerald-300", gold: "text-gold-300" };
  return (
    <div className="rounded-xl bg-white/5 px-2 py-3 text-center sm:px-4">
      <p className="text-[10px] font-black uppercase tracking-widest text-navy-300">{label}</p>
      <p className={cn("mt-1 text-2xl font-black tabular-nums sm:text-3xl", tones[tone])}>{value}</p>
    </div>
  );
}

export default function EventKioskPage() {
  const router = useRouter();
  const id = router.query.id as string | undefined;
  const qc = useQueryClient();
  const { user: kioskUser, logout: kioskLogout } = useAuth();
  const isScanner = kioskUser?.role === "scanner_attendant";

  const [tab, setTab] = useState<"scan" | "guests" | "gate">("scan");
  const [gate, setGate] = useState<string>(() =>
    typeof window !== "undefined"
      ? localStorage.getItem("royalentry_gate_label") || "Gate 1"
      : "Gate 1"
  );
  const gateRef = useRef(gate);
  useEffect(() => {
    gateRef.current = gate;
    if (typeof window !== "undefined") {
      localStorage.setItem("royalentry_gate_label", gate);
    }
  }, [gate]);

  const [selectedGateId, setSelectedGateId] = useState<string>(() =>
    typeof window !== "undefined" ? localStorage.getItem("royalentry_gate_id") ?? "" : ""
  );
  const gateIdRef = useRef(selectedGateId);
  useEffect(() => {
    gateIdRef.current = selectedGateId;
    if (typeof window !== "undefined") {
      if (selectedGateId) localStorage.setItem("royalentry_gate_id", selectedGateId);
      else localStorage.removeItem("royalentry_gate_id");
    }
  }, [selectedGateId]);

  const [online, setOnline] = useState(() => isOnline());
  useEffect(() => {
    const sync = () => setOnline(isOnline());
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const [code, setCode] = useState("");
  const [result, setResult] = useState<ScanResult>({ status: null, message: "" });
  const [otpLink, setOtpLink] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [search, setSearch] = useState("");
  const [headcount, setHeadcount] = useState(0);
  const [walkIn, setWalkIn] = useState({ full_name: "", phone: "", reason: "" });
  const [offlineArrivals, setOfflineArrivals] = useState<OfflineArrivalView[]>([]);
  const [usedWarning, setUsedWarning] = useState<{ link: string; guestName?: string } | null>(null);
  const [queuedScans, setQueuedScans] = useState<QueuedRequest[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<EdgeSyncResult | null>(null);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const [videoStream, setVideoStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastQrRef = useRef("");
  const lastLinkRef = useRef("");

  /* ── Data ─────────────────────────────────────────────────────────────── */
  const { data: stats } = useQuery<ScanStats>({
    queryKey: ["scan-stats", id],
    queryFn: async () => (await api.get(`/events/${id}/scan-stats`)).data.data,
    enabled: !!id,
    refetchInterval: 10_000,
  });

  const { data: event } = useQuery<{ title?: string }>({
    queryKey: ["event-for-scanner", id],
    queryFn: async () => (await api.get(`/events/${id}`)).data.data,
    enabled: !!id,
  });

  const { data: guests = [] } = useQuery<KioskGuest[]>({
    queryKey: ["guests", id],
    queryFn: async () => (await api.get(`/events/${id}/guests?per_page=500`)).data.data ?? [],
    enabled: !!id,
  });

  const { data: invitations = [] } = useQuery<KioskInvitation[]>({
    queryKey: ["invitations", id],
    queryFn: async () => (await api.get(`/events/${id}/invitations?per_page=500`)).data.data ?? [],
    enabled: !!id,
  });

  const { data: report } = useQuery<AttendanceReport>({
    queryKey: ["attendance-report", id],
    queryFn: async () => (await api.get(`/events/${id}/attendance/report`)).data.data,
    enabled: !!id,
  });

  const { data: gates = [] } = useQuery<KioskGate[]>({
    queryKey: ["kiosk-gates", id],
    queryFn: async () => (await api.get(`/events/${id}/gates`)).data.data ?? [],
    enabled: !!id,
    refetchInterval: 30_000,
  });

  const { data: usedTickets = [] } = useQuery<string[]>({
    queryKey: ["kiosk-used-tickets", id],
    queryFn: async () => (await api.get(`/events/${id}/edge/used-tickets`)).data.data ?? [],
    enabled: !!id,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (id && guests.length > 0 && invitations.length > 0) {
      saveEventData(id, guests, invitations);
    }
  }, [id, guests, invitations]);

  useEffect(() => {
    if (id) setOfflineArrivals(getOfflineArrivals(id));
  }, [id, online]);

  const invitationByGuest = useMemo(() => {
    const map = new Map<string, KioskInvitation>();
    invitations.forEach((inv) => {
      if (!map.has(inv.guest_id)) map.set(inv.guest_id, inv);
    });
    return map;
  }, [invitations]);

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return guests
      .filter((g) => {
        const inv = invitationByGuest.get(g.id);
        return (
          (g.full_name ?? "").toLowerCase().includes(q) ||
          (g.phone ?? "").toLowerCase().includes(q) ||
          (g.table_number ?? "").toLowerCase().includes(q) ||
          (inv?.short_link ?? "").toLowerCase().includes(q) ||
          (inv?.scan_payload ?? "").toLowerCase().includes(q)
        );
      })
      .slice(0, 15);
  }, [search, guests, invitationByGuest]);

  const savedHeadcount = report?.headcounts?.find((h) => h.gate === gate)?.headcount ?? 0;
  useEffect(() => {
    setHeadcount(savedHeadcount);
  }, [savedHeadcount, gate]);

  const openGates = useMemo(() => gates.filter((g) => g.is_open), [gates]);
  const selectedGate = openGates.find((g) => g.id === selectedGateId) ?? null;
  const usedTicketSet = useMemo(
    () => new Set(usedTickets.map((link) => String(link).trim())),
    [usedTickets]
  );

  useEffect(() => {
    if (openGates.length > 0 && !openGates.some((g) => g.id === selectedGateId)) {
      setSelectedGateId(openGates[0].id);
    }
  }, [openGates, selectedGateId]);

  // Keep the legacy gate label (used by headcounts/walk-ins) in sync with the
  // selected gate; manual entry stays untouched when no gates are configured.
  useEffect(() => {
    if (selectedGate?.name) setGate(selectedGate.name);
  }, [selectedGate?.id, selectedGate?.name]);

  useEffect(() => {
    setQueuedScans(getQueue().filter((req) => isQueuedScan(req, id)));
  }, [id, online, tab]);

  const guestNameForLink = (link: string): string | undefined => {
    const cached = id ? findGuestByLink(id, link) : null;
    if (cached?.full_name) return cached.full_name as string;
    const inv = invitations.find(
      (i) => i.short_link === link || i.scan_payload === link
    );
    if (!inv) return undefined;
    return guests.find((g) => g.id === inv.guest_id)?.full_name;
  };

  /* ── Mutations ────────────────────────────────────────────────────────── */
  const invalidateGateData = () => {
    qc.invalidateQueries({ queryKey: ["scan-stats", id] });
    qc.invalidateQueries({ queryKey: ["attendance-report", id] });
    qc.invalidateQueries({ queryKey: ["invitations", id] });
  };

  const checkInMutation = useMutation({
    mutationFn: (payload: { short_link: string; scan_source: "qr" | "qr_offline" }) =>
      api.post(`/events/${id}/scan`, {
        ...payload,
        gate: gateRef.current,
        ...(gateIdRef.current ? { gate_id: gateIdRef.current } : {}),
      }),
    onSuccess: (r: any) => {
      const d: CheckInResponse = r.data?.data ?? {};
      const queued = !!r.data?.queued_offline;
      const cachedGuest = id ? findGuestByLink(id, lastLinkRef.current) : null;
      const guest = queued
        ? (cachedGuest?.full_name ?? "guest")
        : (d.guest_name ?? "guest");
      const welcome =
        typeof d.welcome_message === "string" && d.welcome_message
          ? d.welcome_message
          : undefined;
      setResult({
        status: "ok",
        message: welcome ?? `Welcome, ${guest}!`,
        guestCategory: d.guest_category,
        tableNumber: d.table_number,
        seatNumber: d.seat_number,
        partySize: d.party_size,
        entriesUsed: d.entries_used,
        companyName: d.company_name,
        packageName: d.package_name,
        offline: queued,
      });
      toast.success(welcome ?? `Welcome, ${guest}!${queued ? " (offline — will sync)" : ""}`);
      setCode("");
      vibrate([100, 50, 100]);
      invalidateGateData();
    },
    onError: (e: any) => {
      const status = e?.response?.status;
      const codeName = e?.response?.data?.error?.code;
      const backendMsg: string =
        e?.response?.data?.error?.message ?? "Check-in failed.";

      if (status === 428 || codeName === "OTP_REQUIRED") {
        setOtpLink(lastLinkRef.current);
        setOtp("");
        setOtpSent(false);
        setResult({
          status: "otp",
          message: "Identity confirmation required — send a code to this guest.",
        });
        toast("OTP required", { icon: "🔐" });
        vibrate(300);
        return;
      }
      if (codeName === "ALREADY_USED" || status === 409) {
        setResult({ status: "duplicate", message: backendMsg });
        toast.error(backendMsg);
        vibrate(300);
        return;
      }
      if (status === 404) {
        setResult({ status: "error", message: "Invitation not found. Check the code and try again." });
        toast.error("Invitation not found");
        vibrate(300);
        return;
      }
      setResult({ status: "error", message: backendMsg });
      toast.error(backendMsg);
      vibrate(300);
    },
  });

  const sendOtpMutation = useMutation({
    mutationFn: (link: string) =>
      api.post(`/events/${id}/scan/otp/send`, { short_link: link }),
    onSuccess: () => {
      setOtpSent(true);
      toast.success("OTP sent to guest phone");
    },
    onError: (e: any) => {
      const msg = errorMessage(e, "Failed to send OTP");
      setResult({ status: "error", message: msg });
      toast.error(msg);
    },
  });

  const verifyOtpMutation = useMutation({
    mutationFn: (payload: { short_link: string; code: string }) =>
      api.post(`/events/${id}/scan/otp/verify`, {
        short_link: payload.short_link,
        code: payload.code,
        gate: gateRef.current,
        ...(gateIdRef.current ? { gate_id: gateIdRef.current } : {}),
      }),
    onSuccess: (r: any) => {
      const d: CheckInResponse = r.data?.data ?? {};
      const guest = d.guest_name ?? "guest";
      const welcome =
        typeof d.welcome_message === "string" && d.welcome_message
          ? d.welcome_message
          : undefined;
      setResult({
        status: "ok",
        message: welcome ?? `Identity verified. Welcome, ${guest}!`,
        guestCategory: d.guest_category,
        tableNumber: d.table_number,
        seatNumber: d.seat_number,
        partySize: d.party_size,
        entriesUsed: d.entries_used,
        companyName: d.company_name,
        packageName: d.package_name,
      });
      toast.success(welcome ?? `Verified & checked in: ${guest}`);
      setOtpLink(null);
      setOtp("");
      setOtpSent(false);
      setCode("");
      vibrate([100, 50, 100]);
      invalidateGateData();
    },
    onError: (e: any) => {
      const msg = errorMessage(e, "Invalid or expired OTP");
      setResult({ status: "error", message: msg });
      toast.error(msg);
      vibrate(300);
    },
  });

  const headcountMutation = useMutation({
    mutationFn: (count: number) =>
      api.post(`/events/${id}/headcounts`, { gate: gateRef.current || "Gate 1", count }),
    onSuccess: () => {
      toast.success("Headcount saved");
      qc.invalidateQueries({ queryKey: ["attendance-report", id] });
    },
    onError: (e: any) => toast.error(errorMessage(e, "Failed to save headcount")),
  });

  const walkInMutation = useMutation({
    mutationFn: (payload: { full_name: string; phone?: string; reason?: string }) =>
      api.post(`/events/${id}/walk-ins`, { ...payload, gate: gateRef.current }),
    onSuccess: () => {
      toast.success("Walk-in recorded");
      setWalkIn({ full_name: "", phone: "", reason: "" });
      qc.invalidateQueries({ queryKey: ["attendance-report", id] });
    },
    onError: (e: any) => toast.error(errorMessage(e, "Failed to record walk-in")),
  });

  /* ── Scanning ─────────────────────────────────────────────────────────── */
  const submitScan = (rawLink: string, opts?: { skipUsedCheck?: boolean }) => {
    const link = rawLink.trim();
    if (!link) {
      toast.error("Scan or enter a code first");
      return;
    }
    setCode(link);
    setResult({ status: null, message: "" });
    setUsedWarning(null);
    setOtpLink(null);
    setOtp("");
    setOtpSent(false);
    lastLinkRef.current = link;

    // Warn locally before any check-in request goes out — a forwarded QR can
    // be rejected without a round trip to the cloud.
    const ticketCode = normalizeTicketCode(link);
    if (
      !opts?.skipUsedCheck &&
      (usedTicketSet.has(link) || usedTicketSet.has(ticketCode))
    ) {
      const guestName = guestNameForLink(link) ?? guestNameForLink(ticketCode);
      setUsedWarning({ link, guestName });
      setResult({
        status: "used",
        message: `This QR has already been used at the gate${guestName ? ` — ${guestName}` : ""}`,
      });
      toast.error("This QR has already been used at the gate");
      vibrate([200, 100, 200]);
      return;
    }

    if (!online) {
      const guest = id ? findGuestByLink(id, link) : null;
      if (!guest) {
        setResult({
          status: "error",
          message: "Offline: guest not found in the cached list. Go online to load new guests.",
        });
        toast.error("Guest not found in offline cache");
        vibrate(300);
        return;
      }
      if (id && isAlreadyArrivedOffline(id, link)) {
        setResult({ status: "duplicate", message: "Already checked in at this gate (offline)." });
        toast.error("Already checked in offline");
        vibrate(300);
        return;
      }
      if (id) {
        markOfflineArrival(id, link, guest.full_name ?? "guest");
        setOfflineArrivals(getOfflineArrivals(id));
      }
      // The api client queues this mutation and replays it when back online.
      checkInMutation.mutate({ short_link: link, scan_source: "qr_offline" });
      return;
    }

    checkInMutation.mutate({ short_link: link, scan_source: "qr" });
  };

  const submitScanRef = useRef(submitScan);
  submitScanRef.current = submitScan;

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      setVideoStream(stream);
      const video = videoElRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
    } catch {
      toast.error("Camera unavailable — use manual entry");
    }
  };

  const stopCamera = () => {
    videoStream?.getTracks().forEach((track) => track.stop());
    if (videoElRef.current) videoElRef.current.srcObject = null;
    setVideoStream(null);
  };

  useEffect(() => {
    streamRef.current = videoStream;
  }, [videoStream]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  // jsQR auto-scan: decode the camera frame and hand the code to the same
  // check-in path used by manual entry and guest search.
  useEffect(() => {
    if (!videoStream) return;
    const timer = window.setInterval(() => {
      const video = videoElRef.current;
      if (!video || video.readyState < 2) return;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(image.data, image.width, image.height, {
          inversionAttempts: "dontInvert",
        });
        if (decoded?.data && decoded.data !== lastQrRef.current) {
          lastQrRef.current = decoded.data;
          setCode(decoded.data);
          submitScanRef.current(decoded.data);
          window.setTimeout(() => {
            if (lastQrRef.current === decoded.data) lastQrRef.current = "";
          }, 4000);
        }
      } catch {
        // No QR in frame — keep scanning.
      }
    }, 300);
    return () => window.clearInterval(timer);
  }, [videoStream]);

  const handleSendOtp = () => {
    if (!otpLink) return;
    if (!online) {
      toast.error("OTP requires an internet connection");
      return;
    }
    sendOtpMutation.mutate(otpLink);
  };

  const handleVerifyOtp = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!otpLink) return;
    if (!otp.trim()) {
      toast.error("Enter the code from the guest");
      return;
    }
    if (!online) {
      toast.error("OTP requires an internet connection");
      return;
    }
    verifyOtpMutation.mutate({ short_link: otpLink, code: otp.trim() });
  };

  const handleWalkIn = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!walkIn.full_name.trim()) {
      toast.error("Enter the guest's full name");
      return;
    }
    walkInMutation.mutate({
      full_name: walkIn.full_name.trim(),
      ...(walkIn.phone.trim() ? { phone: walkIn.phone.trim() } : {}),
      ...(walkIn.reason.trim() ? { reason: walkIn.reason.trim() } : {}),
    });
  };

  const handleEdgeSync = async () => {
    if (!id) return;
    if (!online) {
      toast.error("Go online to sync offline scans");
      return;
    }
    const items = getQueue().filter((req) => isQueuedScan(req, id));
    if (items.length === 0) {
      toast("Nothing to sync — no queued scans on this device");
      return;
    }

    const scans = items.map((req) => {
      const data = parseQueuedData(req.data);
      const gateId = gateIdRef.current || (typeof data.gate_id === "string" ? data.gate_id : "");
      return {
        client_scan_id: req.id,
        short_link: String(data.short_link ?? ""),
        scanned_at: new Date(req.queuedAt).toISOString(),
        ...(gateId ? { gate_id: gateId } : {}),
        scan_source: "qr_offline",
        notes: typeof data.notes === "string"
          ? data.notes
          : `Kiosk offline scan · ${gateRef.current || "Gate 1"}`,
      };
    }).filter((scan) => scan.short_link);

    if (scans.length === 0) {
      toast("Nothing to sync — no queued scans on this device");
      return;
    }

    setSyncing(true);
    try {
      const res = await api.post(`/events/${id}/edge/sync`, {
        device_id: getKioskDeviceId(),
        scans,
      });
      const d: EdgeSyncResult = res.data?.data ?? {};
      setSyncResult({
        batch_id: d.batch_id,
        accepted: d.accepted ?? 0,
        duplicates: d.duplicates ?? 0,
        rejected: d.rejected ?? 0,
      });

      // Drop only the scans that were accepted into this batch; leave other
      // queued mutations (and other events' scans) for their own sync.
      const syncedIds = new Set(items.map((req) => req.id));
      await flushQueue(async (req) => {
        if (!syncedIds.has(req.id)) throw new Error("keep queued");
      });
      setQueuedScans(getQueue().filter((req) => isQueuedScan(req, id)));

      qc.invalidateQueries({ queryKey: ["kiosk-used-tickets", id] });
      qc.invalidateQueries({ queryKey: ["kiosk-gates", id] });
      invalidateGateData();
      toast.success(
        `Edge sync: ${d.accepted ?? 0} accepted, ${d.duplicates ?? 0} duplicates, ${d.rejected ?? 0} rejected`
      );
      vibrate([100, 50, 100]);
    } catch (e) {
      toast.error(errorMessage(e, "Edge sync failed"));
    } finally {
      setSyncing(false);
    }
  };

  /* ── Presentation ─────────────────────────────────────────────────────── */
  const statusPanelClass =
    result.status === "ok"
      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-50"
      : result.status === "used"
      ? "border-rose-500/70 bg-rose-600/25 text-rose-50"
      : result.status === "duplicate"
      ? "border-amber-400/40 bg-amber-500/15 text-amber-50"
      : result.status === "otp"
      ? "border-violet-400/40 bg-violet-500/15 text-violet-50"
      : result.status === "error"
      ? "border-rose-400/40 bg-rose-500/15 text-rose-50"
      : "border-white/10 bg-white/5 text-white";

  const statusLabel =
    result.status === "ok"
      ? "Checked in"
      : result.status === "used"
      ? "Ticket already used"
      : result.status === "duplicate"
      ? "Already used"
      : result.status === "otp"
      ? "Confirmation needed"
      : result.status === "error"
      ? "Check-in failed"
      : "Ready";

  const StatusIcon =
    result.status === "ok"
      ? CheckCircle2
      : result.status === "used"
      ? AlertTriangle
      : result.status === "duplicate"
      ? Clock
      : result.status === "otp"
      ? ShieldCheck
      : result.status === "error"
      ? XCircle
      : ScanLine;

  const gateDetails = selectedGate
    ? [
        selectedGate.zone ? `Table/Zone: ${selectedGate.zone}` : null,
        selectedGate.capacity && selectedGate.capacity > 0
          ? `${selectedGate.scans}/${selectedGate.capacity} (${selectedGate.occupancy_percent ?? 0}%)`
          : `${selectedGate.scans} scans`,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const tabs = [
    { key: "scan" as const, label: "Scan", icon: ScanLine },
    { key: "guests" as const, label: "Guests", icon: Users },
    { key: "gate" as const, label: "Gate tools", icon: MapPin },
  ];

  return (
    <div className="min-h-screen bg-navy-950 text-white">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-4 px-4 py-4 sm:px-6 sm:py-6">
        {/* Header */}
        <header className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => router.push(isScanner ? "/scanner/events" : `/events/${id ?? ""}`)}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
            aria-label={isScanner ? "Switch event" : "Back to event"}
            title={isScanner ? "Switch event" : "Back to event"}
          >
            <ArrowLeft className="h-6 w-6" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <ScanLine className="h-5 w-5 shrink-0 text-gold-400" />
              <h1 className="truncate text-xl font-black tracking-tight sm:text-2xl">Gate Kiosk</h1>
            </div>
            <p className="truncate text-xs text-navy-300">{event?.title ?? "Guest check-in"}</p>
          </div>
          <div
            className={cn(
              "flex items-center gap-2 rounded-full px-3 py-2 text-[11px] font-black uppercase tracking-wider",
              online ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
            )}
          >
            {online ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
            {online ? "Online" : "Offline"}
            {!online && offlineArrivals.length > 0 && (
              <span className="rounded-full bg-amber-400/20 px-2 py-0.5">
                {offlineArrivals.length} queued
              </span>
            )}
          </div>
          {isScanner && (
            <button
              type="button"
              onClick={kioskLogout}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-5 w-5" />
            </button>
          )}
        </header>

        {/* Gate selection */}
        <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex shrink-0 items-center gap-2">
            <MapPin className="h-5 w-5 text-gold-400" />
            <label htmlFor="kiosk-gate" className="text-[11px] font-black uppercase tracking-widest text-navy-300">
              Gate
            </label>
          </div>
          <div className="min-w-0 flex-1">
            {openGates.length > 0 ? (
              <Select
                id="kiosk-gate"
                value={selectedGateId}
                onChange={(e) => setSelectedGateId(e.target.value)}
                className="w-full border-white/15 bg-navy-900 py-2 text-base font-bold text-white sm:w-64"
              >
                {openGates.map((g) => (
                  <option key={g.id} value={g.id} className="bg-navy-900 text-white">
                    {g.name}{g.zone ? ` · ${g.zone}` : ""}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id="kiosk-gate"
                value={gate}
                onChange={(e) => setGate(e.target.value)}
                placeholder="Gate 1"
                className="w-full border-white/15 bg-white/10 py-2 text-base font-bold text-white placeholder:text-navy-400 sm:w-40"
              />
            )}
            {gateDetails && (
              <p className="mt-1.5 text-xs font-semibold text-navy-200">{gateDetails}</p>
            )}
          </div>
          <span className="text-xs text-navy-300">Recorded on every check-in</span>
          {report?.frozen && <Badge label="Attendance frozen" variant="rose" className="sm:ml-auto" />}
        </div>

        {/* Live stats */}
        <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-black uppercase tracking-widest text-navy-200">Live arrivals</h2>
            <span className="flex items-center gap-1.5 text-[11px] text-navy-300">
              <RefreshCw className="h-3 w-3 animate-pulse" /> refreshes every 10s
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <KioskStat label="Expected" value={stats?.total_guests ?? 0} tone="navy" />
            <KioskStat label="Arrived" value={stats?.arrived ?? 0} tone="green" />
            <KioskStat label="Rate" value={`${stats?.arrival_rate_percent ?? 0}%`} tone="gold" />
          </div>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-gold-400 to-gold-600 transition-all duration-700"
              style={{
                width: `${Math.min(100, Math.max(0, stats?.arrival_rate_percent ?? 0))}%`,
              }}
            />
          </div>
        </section>

        {/* Large status area */}
        <section
          className={cn(
            "min-h-[150px] rounded-2xl border p-5 shadow-lg transition-colors sm:p-6",
            statusPanelClass
          )}
        >
          <div className="flex items-start gap-4">
            <StatusIcon className="mt-0.5 h-9 w-9 shrink-0 sm:h-11 sm:w-11" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-black uppercase tracking-widest opacity-70">{statusLabel}</p>
              <p className="mt-1 break-words text-2xl font-black leading-tight sm:text-3xl">
                {result.message || "Ready for check-in"}
              </p>
              {result.status === "ok" && (
                <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold sm:text-sm">
                  {result.guestCategory && (
                    <span className="rounded-full bg-white/10 px-3 py-1">{result.guestCategory}</span>
                  )}
                  {result.tableNumber && (
                    <span className="rounded-full bg-white/10 px-3 py-1">Table {result.tableNumber}</span>
                  )}
                  {result.seatNumber && (
                    <span className="rounded-full bg-white/10 px-3 py-1">Seat {result.seatNumber}</span>
                  )}
                  {result.partySize != null && (
                    <span className="rounded-full bg-white/10 px-3 py-1">Party {result.partySize}</span>
                  )}
                  {result.entriesUsed != null && result.partySize != null && (
                    <span className="rounded-full bg-white/10 px-3 py-1">
                      Entry {result.entriesUsed}/{result.partySize}
                    </span>
                  )}
                  {result.companyName && (
                    <span className="rounded-full bg-white/10 px-3 py-1">{result.companyName}</span>
                  )}
                  {result.packageName && (
                    <span className="rounded-full bg-white/10 px-3 py-1">{result.packageName}</span>
                  )}
                  {result.offline && (
                    <span className="rounded-full bg-amber-400/20 px-3 py-1">Queued offline</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Kiosk tabs */}
        <nav className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-white/5 p-1.5">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl px-2 py-3 text-xs font-black uppercase tracking-wide transition sm:text-sm",
                tab === key
                  ? "bg-gold-500 text-navy-950 shadow-md"
                  : "text-navy-200 hover:bg-white/10"
              )}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>

        {/* Scan panel */}
        {tab === "scan" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-black uppercase tracking-widest text-navy-200">Camera scan</h2>
                <span className="text-[11px] text-navy-300">Auto-detect QR</span>
              </div>
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-black sm:aspect-video">
                <video
                  ref={videoElRef}
                  className="h-full w-full object-cover"
                  muted
                  playsInline
                  autoPlay
                />
                {!videoStream && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-navy-950/70">
                    <QrCode className="h-14 w-14 text-white/30" />
                    <p className="text-xs font-semibold text-white/60">Camera off</p>
                  </div>
                )}
                {videoStream && (
                  <div className="pointer-events-none absolute inset-6 rounded-lg border-2 border-gold-400/60" />
                )}
              </div>
              <Button
                type="button"
                variant={videoStream ? "danger" : "secondary"}
                size="lg"
                className="mt-3 w-full py-4 text-base"
                onClick={() => (videoStream ? stopCamera() : startCamera())}
              >
                {videoStream ? <CameraOff className="h-5 w-5" /> : <Camera className="h-5 w-5" />}
                {videoStream ? "Stop camera" : "Start camera"}
              </Button>
            </section>

            <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
              <h2 className="mb-3 text-[11px] font-black uppercase tracking-widest text-navy-200">
                Manual check-in
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitScan(code);
                }}
                className="space-y-3"
              >
                <Input
                  id="kiosk-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Scan or enter invitation code"
                  autoComplete="off"
                  className="h-14 border-white/15 bg-white/10 font-mono text-base text-white placeholder:text-navy-400"
                />
                <Button
                  type="submit"
                  size="lg"
                  isLoading={checkInMutation.isPending}
                  className="w-full bg-gold-500 py-5 text-xl font-black tracking-wide text-navy-950 hover:bg-gold-600"
                >
                  <CheckCircle2 className="h-6 w-6" /> CHECK IN
                </Button>
              </form>

              {usedWarning && (
                <div className="mt-4 rounded-xl border-2 border-rose-500/70 bg-rose-600/25 p-4 text-rose-50">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-rose-300" />
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-black leading-tight">
                        This QR has already been used at the gate
                      </p>
                      {usedWarning.guestName && (
                        <p className="mt-1 text-sm font-bold">Guest: {usedWarning.guestName}</p>
                      )}
                      <p className="mt-1 text-xs text-rose-200">
                        Check the ticket before overriding — this may be a forwarded QR.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-3 border-rose-300 text-rose-50 hover:bg-rose-500/20"
                        onClick={() => submitScan(usedWarning.link, { skipUsedCheck: true })}
                      >
                        Check in anyway
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {otpLink && (
                <div className="mt-4 space-y-3 rounded-xl border border-violet-400/40 bg-violet-500/10 p-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-violet-100">
                    <ShieldCheck className="h-5 w-5" /> Identity confirmation required
                  </div>
                  <p className="break-all rounded-lg bg-black/20 p-2 font-mono text-[11px] text-violet-200">
                    {otpLink}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full border-violet-300 text-violet-100 hover:bg-violet-500/20"
                    isLoading={sendOtpMutation.isPending}
                    onClick={handleSendOtp}
                  >
                    Send code to guest
                  </Button>
                  {otpSent && (
                    <p className="text-center text-xs font-semibold text-violet-200">
                      Code sent — ask the guest for it
                    </p>
                  )}
                  <form onSubmit={handleVerifyOtp} className="space-y-3">
                    <Input
                      id="kiosk-otp"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                      placeholder="000000"
                      maxLength={6}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      className="border-white/15 bg-white/10 text-center text-2xl font-black tracking-[0.5em] text-white placeholder:text-navy-400"
                    />
                    <Button
                      type="submit"
                      size="lg"
                      isLoading={verifyOtpMutation.isPending}
                      className="w-full py-4 text-base"
                    >
                      Verify &amp; check in
                    </Button>
                  </form>
                </div>
              )}

              <p className="mt-4 text-xs text-navy-300">
                Offline scans use the cached guest list and sync automatically when connected.
              </p>
            </section>
          </div>
        )}

        {/* Guest search */}
        {tab === "guests" && (
          <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-black uppercase tracking-widest text-navy-200">Find a guest</h2>
              <span className="text-[11px] text-navy-300">{guests.length} cached</span>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-navy-300" />
              <Input
                id="kiosk-guest-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone, table or code"
                className="h-14 border-white/15 bg-white/10 pl-11 text-base text-white placeholder:text-navy-400"
              />
            </div>
            <div className="mt-3 space-y-2">
              {!search.trim() ? (
                <p className="py-8 text-center text-sm text-navy-300">
                  Type a name, phone number or table to find a guest.
                </p>
              ) : searchResults.length === 0 ? (
                <p className="py-8 text-center text-sm text-navy-300">
                  No matching guests in the cached list.
                </p>
              ) : (
                searchResults.map((g) => {
                  const inv = invitationByGuest.get(g.id);
                  const arrived =
                    inv?.status === "scanned" ||
                    (inv?.scan_count ?? 0) > 0 ||
                    offlineArrivals.some((a) => a.short_link === inv?.short_link);
                  const link = inv?.short_link || inv?.scan_payload || "";
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={!link}
                      onClick={() => submitScan(link)}
                      className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3 text-left transition hover:border-gold-400/50 hover:bg-white/10 disabled:opacity-50"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gold-500/15 text-gold-300">
                        <Users className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-white">{g.full_name}</span>
                        <span className="block truncate text-xs text-navy-300">
                          {[
                            g.guest_category,
                            g.table_number ? `Table ${g.table_number}` : null,
                            g.party_size ? `Party ${g.party_size}` : null,
                            g.phone,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {arrived ? <Badge label="Arrived" variant="green" /> : <Badge label="Pending" variant="gold" />}
                    </button>
                  );
                })
              )}
            </div>
          </section>
        )}

        {/* Gate tools */}
        {tab === "gate" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
              <h2 className="text-[11px] font-black uppercase tracking-widest text-navy-200">
                Headcount · {gate || "Gate 1"}
              </h2>
              <p className="mt-1 text-xs text-navy-300">Last saved: {savedHeadcount}</p>
              <div className="my-5 flex items-center justify-center gap-5">
                <button
                  type="button"
                  onClick={() => setHeadcount((v) => Math.max(0, v - 1))}
                  className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 text-white transition active:scale-95"
                  aria-label="Decrease headcount"
                >
                  <Minus className="h-7 w-7" />
                </button>
                <span className="min-w-[5rem] text-center text-5xl font-black tabular-nums text-gold-300">
                  {headcount}
                </span>
                <button
                  type="button"
                  onClick={() => setHeadcount((v) => v + 1)}
                  className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gold-500 text-navy-950 transition active:scale-95"
                  aria-label="Increase headcount"
                >
                  <Plus className="h-7 w-7" />
                </button>
              </div>
              <Button
                type="button"
                size="lg"
                className="w-full py-4 text-base"
                isLoading={headcountMutation.isPending}
                onClick={() => headcountMutation.mutate(headcount)}
              >
                <Save className="h-5 w-5" /> Save headcount
              </Button>
            </section>

            <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5">
              <h2 className="text-[11px] font-black uppercase tracking-widest text-navy-200">Record walk-in</h2>
              <form onSubmit={handleWalkIn} className="mt-3 space-y-3">
                <div>
                  <label htmlFor="kiosk-walkin-name" className="mb-1 block text-[11px] font-bold uppercase tracking-widest text-navy-300">
                    Full name
                  </label>
                  <Input
                    id="kiosk-walkin-name"
                    value={walkIn.full_name}
                    onChange={(e) => setWalkIn((v) => ({ ...v, full_name: e.target.value }))}
                    placeholder="Guest full name"
                    className="border-white/15 bg-white/10 text-white placeholder:text-navy-400"
                  />
                </div>
                <div>
                  <label htmlFor="kiosk-walkin-phone" className="mb-1 block text-[11px] font-bold uppercase tracking-widest text-navy-300">
                    Phone (optional)
                  </label>
                  <Input
                    id="kiosk-walkin-phone"
                    value={walkIn.phone}
                    onChange={(e) => setWalkIn((v) => ({ ...v, phone: e.target.value }))}
                    placeholder="Phone number"
                    inputMode="tel"
                    className="border-white/15 bg-white/10 text-white placeholder:text-navy-400"
                  />
                </div>
                <div>
                  <label htmlFor="kiosk-walkin-reason" className="mb-1 block text-[11px] font-bold uppercase tracking-widest text-navy-300">
                    Reason (optional)
                  </label>
                  <Textarea
                    id="kiosk-walkin-reason"
                    value={walkIn.reason}
                    onChange={(e) => setWalkIn((v) => ({ ...v, reason: e.target.value }))}
                    placeholder="e.g. Invitation lost"
                    rows={2}
                    className="border-white/15 bg-white/10 text-white placeholder:text-navy-400"
                  />
                </div>
                <Button
                  type="submit"
                  size="lg"
                  className="w-full py-4 text-base"
                  isLoading={walkInMutation.isPending}
                >
                  <UserPlus className="h-5 w-5" /> Record walk-in
                </Button>
              </form>
            </section>

            <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5 lg:col-span-2">
              <h2 className="text-[11px] font-black uppercase tracking-widest text-navy-200">
                Attendance snapshot
              </h2>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/5 py-3">
                  <p className="text-2xl font-black text-white">{report?.verified ?? 0}</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-navy-300">Verified</p>
                </div>
                <div className="rounded-xl bg-white/5 py-3">
                  <p className="text-2xl font-black text-gold-300">{report?.reconciled ?? 0}</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-navy-300">Reconciled</p>
                </div>
                <div className="rounded-xl bg-white/5 py-3">
                  <p className="text-2xl font-black text-emerald-300">{report?.walk_ins ?? 0}</p>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-navy-300">Walk-ins</p>
                </div>
              </div>
            </section>

            {/* Edge sync */}
            <section className="rounded-2xl border border-white/10 bg-white/5 p-4 sm:p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[11px] font-black uppercase tracking-widest text-navy-200">
                  Edge sync
                </h2>
                <span className="text-[11px] font-bold text-navy-300">
                  {queuedScans.length} queued scan{queuedScans.length === 1 ? "" : "s"} on this device
                </span>
              </div>
              <p className="mt-1 text-xs text-navy-300">
                Replays offline check-ins to the cloud with this device&apos;s ID. Duplicates are safe —
                the server de-duplicates by scan ID.
              </p>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                className="mt-3 w-full py-4 text-base"
                isLoading={syncing}
                disabled={!online || queuedScans.length === 0}
                onClick={handleEdgeSync}
              >
                <RefreshCw className="h-5 w-5" /> Sync offline scans
              </Button>
              {!online && (
                <p className="mt-2 text-center text-xs font-semibold text-amber-300">
                  Connect to the internet to sync.
                </p>
              )}
              {syncResult && (
                <div className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-emerald-50">
                  <p className="text-xs font-black uppercase tracking-widest text-emerald-200">
                    Last sync{syncResult.batch_id ? ` · ${syncResult.batch_id.slice(0, 8)}` : ""}
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-white/5 py-2">
                      <p className="text-xl font-black text-emerald-300">{syncResult.accepted}</p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-navy-300">Accepted</p>
                    </div>
                    <div className="rounded-lg bg-white/5 py-2">
                      <p className="text-xl font-black text-amber-300">{syncResult.duplicates}</p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-navy-300">Duplicates</p>
                    </div>
                    <div className="rounded-lg bg-white/5 py-2">
                      <p className="text-xl font-black text-rose-300">{syncResult.rejected}</p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-navy-300">Rejected</p>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
