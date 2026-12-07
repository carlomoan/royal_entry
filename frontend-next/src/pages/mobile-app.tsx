"use client";
import { useQuery } from "@tanstack/react-query";
import { Apple, Download, Info, Smartphone } from "lucide-react";
import api from "@/lib/api";
import BrandLogo from "@/components/brand/BrandLogo";

type PublicSettings = {
  android_app_url?: string | null;
  ios_app_url?: string | null;
  android_app_version?: string | null;
  ios_app_version?: string | null;
  app_download_notes?: string | null;
  support_email?: string | null;
};

function asText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number") return String(value);
  return null;
}

export default function MobileAppPage() {
  const { data: settings = {} } = useQuery({
    queryKey: ["public-settings"],
    queryFn: async () => (await api.get("/settings/public")).data.data ?? {},
  });

  const s = settings as PublicSettings;
  const androidUrl = asText(s.android_app_url);
  const iosUrl = asText(s.ios_app_url);
  const notes = asText(s.app_download_notes);
  const support = asText(s.support_email);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <BrandLogo className="h-11 w-11 shrink-0" />
        <div>
          <h1 className="text-2xl font-black tracking-tight text-navy-950">RoyalEntry Mobile App</h1>
          <p className="text-sm text-slate-500">
            Take the gate kiosk with you — scan guests from your phone.
          </p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-950 text-gold-400">
            <Smartphone className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-lg font-bold text-navy-950">Android</h2>
          <p className="mt-1 text-sm text-slate-500">
            Install the APK on any Android 8+ phone or tablet.
          </p>
          {s.android_app_version && (
            <p className="mt-2 text-xs font-semibold text-slate-400">
              Version {s.android_app_version}
            </p>
          )}
          {androidUrl ? (
            <a
              href={androidUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 px-4 py-3 text-sm font-black text-navy-950 transition hover:bg-gold-600"
            >
              <Download className="h-5 w-5" /> Download APK
            </a>
          ) : (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs font-semibold text-amber-800">
              Android build not published yet
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-950 text-gold-400">
            <Apple className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-lg font-bold text-navy-950">iOS</h2>
          <p className="mt-1 text-sm text-slate-500">
            Install the app on iPhone or iPad.
          </p>
          {s.ios_app_version && (
            <p className="mt-2 text-xs font-semibold text-slate-400">
              Version {s.ios_app_version}
            </p>
          )}
          {iosUrl ? (
            <a
              href={iosUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-950 px-4 py-3 text-sm font-black text-white transition hover:bg-navy-800"
            >
              <Download className="h-5 w-5" /> Download for iOS
            </a>
          ) : (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs font-semibold text-amber-800">
              iOS build not published yet
            </div>
          )}
        </section>
      </div>

      {notes && (
        <div className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" />
          <p className="whitespace-pre-wrap">{notes}</p>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
        <p className="font-semibold text-navy-950">How to use the app</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Install the app on your phone.</li>
          <li>Sign in with your RoyalEntry account.</li>
          <li>Scanner staff see only the events assigned to them.</li>
          <li>Open an event, then tap <strong>Open Gate Kiosk</strong> to start scanning.</li>
        </ol>
        {support && (
          <p className="mt-3 text-xs text-slate-500">
            Need help? Contact <a className="font-semibold text-gold-700 underline" href={`mailto:${support}`}>{support}</a>.
          </p>
        )}
      </div>
    </div>
  );
}
