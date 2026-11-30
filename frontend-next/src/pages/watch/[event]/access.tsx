"use client";
// Public viewer pass redemption (/watch/<event>/access) — activates a pass on this device.
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Monitor,
  Play,
  RefreshCw,
  Ticket,
} from "lucide-react";
import api from "@/lib/api";
import { Badge, Button, Card, Input } from "@/components/ui";
import BrandLogo from "@/components/brand/BrandLogo";

const DEVICE_STORAGE_KEY = "royalentry_device_id";

type PassStatus = {
  pass_code?: string;
  holder_name?: string;
  status?: string;
  device_limit?: number;
  devices?: unknown[];
  has_stream?: boolean;
};

type Activation = {
  devices_registered?: number;
  device_limit?: number;
  stream_url?: string | null;
};

type ApiError = {
  response?: {
    status?: number;
    data?: { error?: string | { message?: string }; message?: string };
  };
};

function createDeviceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function rawError(error: ApiError | null): string {
  const data = error?.response?.data;
  const nested = data?.error;
  return (typeof nested === "string" ? nested : nested?.message) ?? data?.message ?? "";
}

function friendlyError(error: ApiError | null, fallback: string): string {
  const status = error?.response?.status;
  const message = rawError(error).toLowerCase();
  if (status === 404 || message.includes("not found") || message.includes("invalid code")) {
    return "We couldn't find a pass with that code. Double-check it and try again.";
  }
  if (
    status === 409 ||
    message.includes("device limit") ||
    message.includes("limit reached") ||
    message.includes("maximum device")
  ) {
    return "This pass has reached its device limit. Remove a registered device or contact the organizer for a higher limit.";
  }
  if (message.includes("already registered")) {
    return "This device is already registered for this pass — you can continue to the stream.";
  }
  if (
    status === 403 ||
    status === 410 ||
    message.includes("revoked") ||
    message.includes("expired") ||
    message.includes("suspended") ||
    message.includes("inactive") ||
    message.includes("not active")
  ) {
    return "This pass is no longer active — it may have been revoked or expired. Contact the organizer for help.";
  }
  return rawError(error) || fallback;
}

export default function ViewerPassAccessPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [statusCode, setStatusCode] = useState("");
  const [activation, setActivation] = useState<Activation | null>(null);
  const [activationError, setActivationError] = useState<string | null>(null);

  useEffect(() => {
    let id = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!id) {
      id = createDeviceId();
      localStorage.setItem(DEVICE_STORAGE_KEY, id);
    }
    setDeviceId(id);
  }, []);

  useEffect(() => {
    if (router.isReady && typeof router.query.code === "string") {
      setCode(router.query.code);
    }
  }, [router.isReady, router.query.code]);

  const statusQuery = useQuery<PassStatus, ApiError>({
    queryKey: ["viewer-pass-status", statusCode],
    queryFn: async () =>
      (await api.get(`/public/viewer-passes/${encodeURIComponent(statusCode)}`)).data.data,
    enabled: !!statusCode,
    retry: 1,
  });

  const activate = useMutation<Activation, ApiError, { code: string; deviceId: string }>({
    mutationFn: async ({ code: passCode, deviceId: id }) =>
      (await api.post(`/public/viewer-passes/${encodeURIComponent(passCode)}/activate`, { device_id: id })).data.data,
    onSuccess: (data) => {
      setActivationError(null);
      setActivation(data ?? {});
      toast.success("Pass activated on this device");
    },
    onError: (error) => {
      const message = friendlyError(error, "Could not activate this pass. Please try again.");
      setActivationError(message);
      toast.error(message);
    },
  });

  const handleActivate = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const value = code.trim();
    if (!value) {
      toast.error("Enter your pass code.");
      return;
    }
    if (!deviceId) {
      toast.error("This device is still being prepared — please try again.");
      return;
    }
    setActivationError(null);
    activate.mutate({ code: value, deviceId });
  };

  const checkStatus = () => {
    const value = code.trim();
    if (!value) {
      toast.error("Enter a pass code to check its status.");
      return;
    }
    if (value === statusCode) {
      statusQuery.refetch();
    } else {
      setStatusCode(value);
    }
  };

  const registered = activation?.devices_registered ?? statusQuery.data?.devices?.length ?? 0;
  const limit = activation?.device_limit ?? statusQuery.data?.device_limit;
  const streamUrl = activation?.stream_url;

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
          <h1 className="mt-3 break-words text-2xl font-black sm:text-3xl">Viewer access</h1>
          <p className="mt-1 break-words text-sm text-white/70">
            Activate your pass to watch the live stream on this device.
          </p>
        </div>

        <Card className="overflow-hidden p-0 shadow-2xl">
          <div className="bg-navy-950 px-5 py-6 text-white sm:px-8">
            <div className="flex items-center gap-2">
              <Ticket className="h-5 w-5 flex-shrink-0 text-gold-400" />
              <h2 className="break-words text-lg font-bold">Redeem your pass</h2>
            </div>
            <p className="mt-2 break-words text-sm text-white/70">
              Enter the pass code from your confirmation page, then activate it on this device.
            </p>
          </div>

          <div className="space-y-6 p-5 sm:p-8">
            <form onSubmit={handleActivate} className="space-y-4">
              <Input
                label="Pass code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. RE-VP-1234"
                autoCapitalize="characters"
                autoComplete="off"
              />
              <div>
                <Input
                  label="Device ID"
                  value={deviceId}
                  readOnly
                  className="break-all font-mono text-xs"
                />
                <p className="mt-1 text-xs text-slate-400">
                  Generated automatically and saved on this browser.
                </p>
              </div>

              {activationError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  <span className="break-words">{activationError}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <Button type="submit" size="lg" isLoading={activate.isPending}>
                  {activate.isPending ? "Activating…" : "Activate pass"}
                </Button>
                <Button type="button" variant="ghost" size="lg" onClick={checkStatus} disabled={statusQuery.isFetching}>
                  <RefreshCw className={`h-4 w-4 ${statusQuery.isFetching ? "animate-spin" : ""}`} />
                  Check status
                </Button>
              </div>
            </form>

            {activation && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-emerald-600" />
                  <h3 className="break-words font-bold text-emerald-900">Access ready</h3>
                </div>
                <p className="mt-3 inline-flex items-center gap-2 text-sm text-emerald-800">
                  <Monitor className="h-4 w-4 flex-shrink-0" />
                  Registered devices: <strong>{registered}</strong>
                  {limit !== undefined ? ` of ${limit}` : ""}
                </p>
                <div className="mt-4">
                  {streamUrl ? (
                    <a
                      href={streamUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-navy-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-navy-800"
                    >
                      <Play className="h-4 w-4" />
                      Open live stream
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : (
                    <p className="break-words rounded-lg border border-emerald-200 bg-white p-3 text-sm text-emerald-800">
                      Stream link will appear here once the organizer publishes it.
                    </p>
                  )}
                </div>
              </div>
            )}

            {statusQuery.isError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span className="break-words">
                  {friendlyError(statusQuery.error, "Could not check this pass. Please try again.")}
                </span>
              </div>
            )}

            {statusQuery.data && (
              <div className="rounded-xl border border-navy-100 bg-navy-50 p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-navy-950">Pass status</h3>
                  {statusQuery.data.status && <Badge label={statusQuery.data.status} />}
                </div>
                <dl className="mt-3 space-y-2 break-words text-sm text-slate-700">
                  {statusQuery.data.holder_name && (
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-semibold text-navy-900">Holder:</dt>
                      <dd className="break-words">{statusQuery.data.holder_name}</dd>
                    </div>
                  )}
                  {statusQuery.data.pass_code && (
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-semibold text-navy-900">Code:</dt>
                      <dd className="break-all font-mono">{statusQuery.data.pass_code}</dd>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="font-semibold text-navy-900">Devices:</dt>
                    <dd>
                      {statusQuery.data.devices?.length ?? 0}
                      {statusQuery.data.device_limit !== undefined ? ` of ${statusQuery.data.device_limit}` : ""}
                    </dd>
                  </div>
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="font-semibold text-navy-900">Stream:</dt>
                    <dd>{statusQuery.data.has_stream ? "Published" : "Not published yet"}</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </Card>

        <p className="mt-6 text-center text-xs text-white/50">Powered by RoyalEntry</p>
      </div>
    </div>
  );
}
