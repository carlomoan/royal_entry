"use client";
// Public certificate verification (/certificate/<code>) — no login required.
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/router";
import {
  AlertCircle, Award, Building2, CalendarDays, CheckCircle2, Hash,
  Loader2, Search, ShieldCheck, User, XCircle,
} from "lucide-react";
import api from "@/lib/api";
import { Badge, Button, Input } from "@/components/ui";
import BrandLogo from "@/components/brand/BrandLogo";
import { formatDate } from "@/lib/utils";

type CertificateData = {
  valid: boolean;
  certificate_code: string;
  recipient_name: string;
  program?: string | null;
  event_title: string;
  event_date?: string | null;
  organization_name: string;
  issued_at?: string | null;
  status: string;
};

function InfoRow({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value?: string | null;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <Icon className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold-600" />
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">{label}</p>
        <p className="mt-1 break-words text-sm font-semibold text-slate-800">{value || "—"}</p>
      </div>
    </div>
  );
}

export default function CertificateVerificationPage() {
  const router = useRouter();
  const code = typeof router.query.code === "string" ? router.query.code : undefined;
  const [lookup, setLookup] = useState("");

  const { data, isLoading, isError } = useQuery<CertificateData>({
    queryKey: ["public-certificate", code],
    queryFn: async () =>
      (await api.get(`/public/certificates/${encodeURIComponent(code!)}`)).data.data,
    enabled: !!code,
    retry: false,
  });

  const verifyAnother = (event: FormEvent) => {
    event.preventDefault();
    const next = lookup.trim();
    if (!next) return;
    setLookup("");
    router.push(`/certificate/${encodeURIComponent(next)}`);
  };

  const renderResult = () => {
    if (!code) {
      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
          <Search className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 break-words text-sm text-slate-600">
            Enter a certificate code below to check its authenticity.
          </p>
        </div>
      );
    }

    if (isLoading) {
      return (
        <div className="flex flex-col items-center gap-3 py-12">
          <Loader2 className="h-10 w-10 animate-spin text-gold-500" />
          <p className="break-words text-sm text-slate-500">Verifying certificate…</p>
        </div>
      );
    }

    if (isError || !data) {
      return (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="mt-3 break-words text-lg font-bold text-rose-800">Certificate not found</h2>
          <p className="mt-2 break-words text-sm text-rose-700">
            No certificate matches <span className="font-semibold">{code}</span>. Check the code and try again.
          </p>
        </div>
      );
    }

    if (!data.valid) {
      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-center">
            <XCircle className="mx-auto h-10 w-10 text-rose-500" />
            <h2 className="mt-3 break-words text-lg font-bold text-rose-800">
              Invalid / revoked certificate
            </h2>
            <p className="mt-2 break-words text-sm text-rose-700">
              This certificate is no longer valid. Contact the issuing organization for assistance.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <Badge label={data.status || "revoked"} variant="rose" />
              <Badge label={data.certificate_code} variant="slate" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <InfoRow icon={User} label="Recipient" value={data.recipient_name} />
            <InfoRow icon={Building2} label="Organization" value={data.organization_name} />
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h2 className="mt-3 break-words text-lg font-bold text-emerald-800">Valid certificate</h2>
          <p className="mt-2 break-words text-sm text-emerald-700">
            This certificate is authentic and currently in good standing.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <Badge label={data.status || "valid"} variant="green" />
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InfoRow icon={User} label="Recipient" value={data.recipient_name} />
          <InfoRow icon={Award} label="Program" value={data.program} />
          <InfoRow icon={CalendarDays} label="Event" value={data.event_title} />
          <InfoRow icon={CalendarDays} label="Event date" value={formatDate(data.event_date)} />
          <InfoRow icon={Building2} label="Issuing organization" value={data.organization_name} />
          <InfoRow icon={CalendarDays} label="Issue date" value={formatDate(data.issued_at)} />
        </div>

        <div className="flex min-w-0 items-start gap-3 rounded-xl border border-gold-200 bg-gold-50 p-4">
          <Hash className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold-700" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-gold-700">
              Certificate code
            </p>
            <p className="mt-1 break-words font-mono text-sm font-bold text-navy-950">
              {data.certificate_code}
            </p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-navy-950 via-navy-900 to-navy-950 px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-2xl space-y-5">
        <div className="flex justify-center">
          <BrandLogo
            showName
            className="h-10 w-10"
            nameClassName="text-sm font-bold uppercase tracking-[0.3em] text-white"
          />
        </div>

        <div className="overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="border-b border-slate-100 bg-navy-950 px-5 py-7 text-center text-white sm:px-8">
            <Award className="mx-auto h-9 w-9 text-gold-400" />
            <h1 className="mt-2 break-words text-2xl font-black sm:text-3xl">
              Certificate Verification
            </h1>
            <p className="mt-2 break-words text-sm text-slate-300">
              Verify the authenticity of a RoyalEntry certificate
            </p>
          </div>

          <div className="p-5 sm:p-8">
            {renderResult()}

            <form onSubmit={verifyAnother} className="mt-6 border-t border-slate-100 pt-6">
              <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-500">
                Try another code
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Input
                  label="Certificate code"
                  className="min-w-0 flex-1"
                  placeholder="CERT-20260101-XXXXXXXXXX"
                  value={lookup}
                  onChange={(event) => setLookup(event.target.value)}
                />
                <Button type="submit" className="sm:mb-0" disabled={!lookup.trim()}>
                  <Search className="h-4 w-4" /> Verify
                </Button>
              </div>
            </form>
          </div>
        </div>

        <p className="flex flex-wrap items-center justify-center gap-1.5 text-center text-xs text-slate-400">
          Powered by
          <BrandLogo showName className="h-4 w-4" nameClassName="text-xs font-semibold text-slate-300" />
        </p>
      </div>
    </div>
  );
}
