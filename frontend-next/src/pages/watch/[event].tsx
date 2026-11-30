"use client";
// Public viewer pass purchase (/watch/<event>) — issues a remote access pass with a device limit.
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Copy,
  MapPin,
  Monitor,
  Ticket,
} from "lucide-react";
import api from "@/lib/api";
import { Button, Card, Input, Select } from "@/components/ui";
import BrandLogo from "@/components/brand/BrandLogo";
import { formatDate } from "@/lib/utils";

type EventInfo = {
  event_id?: string;
  title: string;
  venue?: string | null;
  event_date?: string | null;
};

type ViewerPass = {
  id?: string;
  pass_code?: string;
  order_id?: string;
  amount_tsh?: number | string | null;
  queued_offline?: boolean;
};

type ApiError = {
  response?: { data?: { error?: { message?: string }; message?: string } };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function priceLabel(amount?: number | string | null): string {
  if (amount === null || amount === undefined) return "Price confirmed at creation";
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return String(amount);
  return `TZS ${numeric.toLocaleString("en-US")}${numeric === 0 ? " — free preview" : ""}`;
}

export default function WatchEventPage() {
  const router = useRouter();
  const eventId = typeof router.query.event === "string" ? router.query.event : undefined;

  const [holderName, setHolderName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [deviceLimit, setDeviceLimit] = useState("1");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pass, setPass] = useState<ViewerPass | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: info, isLoading, isError } = useQuery<EventInfo>({
    queryKey: ["public-watch-event", eventId],
    queryFn: async () =>
      (await api.get(`/public/w/${encodeURIComponent(eventId!)}`)).data.data,
    enabled: !!eventId,
    retry: 1,
  });

  const purchase = useMutation<ViewerPass, ApiError, {
    holder_name: string;
    email?: string;
    phone?: string;
    device_limit: number;
  }>({
    mutationFn: async (payload) =>
      (await api.post(`/public/events/${encodeURIComponent(eventId!)}/viewer-passes`, payload)).data.data,
    onSuccess: (data) => {
      setSubmitError(null);
      setPass(data ?? {});
      setCopied(false);
      toast.success(data?.queued_offline ? "Pass saved offline" : "Viewer pass created");
    },
    onError: (error) => {
      const message =
        error?.response?.data?.error?.message ??
        error?.response?.data?.message ??
        "Could not create your viewer pass. Please try again.";
      setSubmitError(message);
      toast.error(message);
    },
  });

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!holderName.trim()) nextErrors.holder_name = "Holder name is required.";
    if (email.trim() && !EMAIL_RE.test(email.trim())) nextErrors.email = "Enter a valid email address.";
    const limit = Number(deviceLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
      nextErrors.device_limit = "Choose between 1 and 10 devices.";
    }
    setErrors(nextErrors);
    const firstError = Object.values(nextErrors)[0];
    if (firstError) {
      toast.error(firstError);
      return;
    }
    setSubmitError(null);
    purchase.mutate({
      holder_name: holderName.trim(),
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      device_limit: limit,
    });
  };

  const copyCode = async () => {
    if (!pass?.pass_code) return;
    try {
      await navigator.clipboard.writeText(pass.pass_code);
      setCopied(true);
      toast.success("Pass code copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy automatically — please select and copy the code manually.");
    }
  };

  if (!router.isReady || (isLoading && !info)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-6 text-white">
        <Ticket className="h-8 w-8 animate-pulse text-gold-400" />
        <p className="text-sm text-white/70">Loading event details…</p>
      </div>
    );
  }

  if (!eventId || isError || !info) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="mt-3 break-words text-xl font-bold text-navy-950">Invalid watch link</h1>
          <p className="mt-2 break-words text-sm text-slate-600">
            This link may have expired or is no longer valid. Please check with your organizer for a new one.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-xl">
        <div className="mb-6 text-center text-white">
          <div className="flex justify-center">
            <BrandLogo
              showName
              className="h-10 w-10"
              nameClassName="text-sm font-bold uppercase tracking-[0.3em] text-white"
            />
          </div>
          <h1 className="mt-3 break-words text-2xl font-black sm:text-3xl">Watch the event</h1>
          <p className="mt-1 break-words text-sm text-white/70">
            Get a viewer pass for remote access to the live stream.
          </p>
        </div>

        <Card className="overflow-hidden p-0 shadow-2xl">
          <div className="bg-navy-950 px-5 py-6 text-white sm:px-8">
            <p className="text-xs font-semibold uppercase tracking-widest text-gold-400">You are watching</p>
            <h2 className="mt-1 break-words text-xl font-black sm:text-2xl">{info.title}</h2>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/70">
              <span className="inline-flex min-w-0 items-center gap-2 break-words">
                <CalendarDays className="h-4 w-4 flex-shrink-0 text-gold-400" />
                {formatDate(info.event_date)}
              </span>
              {info.venue && (
                <span className="inline-flex min-w-0 items-center gap-2 break-words">
                  <MapPin className="h-4 w-4 flex-shrink-0 text-gold-400" />
                  {info.venue}
                </span>
              )}
            </div>
          </div>

          {pass ? (
            pass.pass_code ? (
              <div className="space-y-5 p-5 sm:p-8">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                  <h3 className="mt-3 break-words text-lg font-bold text-emerald-900">Your viewer pass is ready</h3>
                  <p className="mt-2 break-words text-sm text-emerald-800">
                    Keep this code safe — it is what you will use to activate access on your device.
                  </p>
                  <div className="mt-4 rounded-lg border border-emerald-200 bg-white p-4">
                    <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Pass code</p>
                    <p className="mt-1 break-all font-mono text-xl font-black text-navy-950 sm:text-2xl">
                      {pass.pass_code}
                    </p>
                    <Button type="button" variant="ghost" size="sm" className="mt-3" onClick={copyCode}>
                      <Copy className="h-4 w-4" />
                      {copied ? "Copied" : "Copy code"}
                    </Button>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-emerald-800">
                    <span className="inline-flex items-center gap-2">
                      <Monitor className="h-4 w-4 flex-shrink-0" />
                      Up to {deviceLimit} device{deviceLimit === "1" ? "" : "s"}
                    </span>
                    <span>{priceLabel(pass.amount_tsh)}</span>
                  </div>
                </div>
                <Link
                  href={`/watch/${encodeURIComponent(eventId)}/access?code=${encodeURIComponent(pass.pass_code)}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gold-500 px-4 py-3 text-sm font-semibold text-navy-950 shadow-sm transition hover:bg-gold-600 focus:outline-none focus:ring-4 focus:ring-gold-200"
                >
                  Activate this pass on a device
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Button type="button" variant="secondary" className="w-full" onClick={() => setPass(null)}>
                  Create another pass
                </Button>
              </div>
            ) : (
              <div className="space-y-3 p-5 text-center sm:p-8">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                <h3 className="break-words text-lg font-bold text-navy-950">Pass saved on this device</h3>
                <p className="break-words text-sm text-slate-600">
                  Your pass code will appear here once the connection is restored and the pass is confirmed.
                </p>
              </div>
            )
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6 p-5 sm:p-8">
              <div>
                <div className="mb-4 flex items-center gap-2">
                  <Ticket className="h-5 w-5 text-gold-600" />
                  <h3 className="text-base font-bold text-slate-900">Viewer pass details</h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Holder name *"
                    required
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    error={errors.holder_name}
                    placeholder="e.g. Jane Doe"
                    autoComplete="name"
                    className="sm:col-span-2"
                  />
                  <Input
                    label="Email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    error={errors.email}
                    placeholder="jane@example.com"
                    autoComplete="email"
                    className="sm:col-span-2"
                  />
                  <Input
                    label="Phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+255 712 345 678"
                    autoComplete="tel"
                    className="sm:col-span-2"
                  />
                  <div className="sm:col-span-2">
                    <Select
                      label="Device limit"
                      value={deviceLimit}
                      onChange={(e) => setDeviceLimit(e.target.value)}
                      error={errors.device_limit}
                    >
                      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {n} device{n === 1 ? "" : "s"}
                        </option>
                      ))}
                    </Select>
                    <p className="mt-1 text-xs text-slate-400">
                      How many devices can use this pass at once.
                    </p>
                  </div>
                </div>
              </div>

              {submitError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  <span className="break-words">{submitError}</span>
                </div>
              )}

              <Button type="submit" size="lg" className="w-full" isLoading={purchase.isPending}>
                {purchase.isPending ? "Creating your pass…" : "Create viewer pass"}
              </Button>
              <p className="text-center text-xs text-slate-400">
                The price is confirmed when your pass is created. Free preview passes cost nothing.
              </p>
            </form>
          )}
        </Card>

        <p className="mt-6 text-center text-xs text-white/50">Powered by RoyalEntry</p>
      </div>
    </div>
  );
}
