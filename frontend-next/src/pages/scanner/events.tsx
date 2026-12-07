"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Download, LogOut, MapPin, ScanLine, Users } from "lucide-react";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth";
import BrandLogo from "@/components/brand/BrandLogo";
import { useRouter } from "next/router";

type AssignedEvent = {
  id: string;
  title: string;
  event_mode?: string | null;
  status?: string | null;
  event_date?: string | null;
  event_time?: string | null;
  venue_name?: string | null;
  guest_count_expected?: number | null;
  gate_id?: string | null;
  gate_name?: string | null;
  zone?: string | null;
};

export default function ScannerMyEvents() {
  const router = useRouter();
  const { user, logout } = useAuth();

  const { data: events = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["my-assigned-events"],
    queryFn: async () => (await api.get("/my/events")).data.data ?? [],
  });

  const assigned = events as AssignedEvent[];

  return (
    <div className="min-h-screen bg-navy-950 text-white">
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-4 sm:px-8">
        <BrandLogo className="h-10 w-10 shrink-0" showName nameClassName="text-lg font-bold text-white" />
        <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push("/mobile-app")}
            className="hidden items-center gap-1.5 rounded-lg bg-gold-500/15 px-3 py-2 text-xs font-bold text-gold-300 transition hover:bg-gold-500/25 sm:inline-flex"
          >
            <Download className="h-4 w-4" /> Get the app
          </button>
          <span className="hidden text-xs text-navy-300 sm:inline">{user?.full_name}</span>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-gold-500/15 text-gold-300">
            <ScanLine className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">My Events</h1>
            <p className="text-sm text-navy-300">Choose an event to open its gate kiosk.</p>
          </div>
        </div>

        {isError && (
          <div className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-100">
            <span>Your assigned events could not be loaded.</span>
            <button onClick={() => refetch()} className="font-bold underline">Retry</button>
          </div>
        )}

        {isLoading ? (
          <div className="mt-8 space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-2xl bg-white/5" />
            ))}
          </div>
        ) : assigned.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-white/10 bg-white/5 p-10 text-center">
            <p className="font-bold text-white">No events assigned to you yet</p>
            <p className="mt-1 text-sm text-navy-300">
              Ask an event manager to assign you to an event from its Staff tab.
            </p>
          </div>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {assigned.map((event) => {
              const isActive = event.status === "active";
              return (
                <section
                  key={event.id}
                  className="flex flex-col rounded-2xl border border-white/10 bg-white/5 p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-lg font-bold text-white">{event.title}</h2>
                    {isActive ? (
                      <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-300">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> Live
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-black uppercase text-navy-300">
                        {event.status ?? "Draft"}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 space-y-1.5 text-xs text-navy-300">
                    {event.event_date && (
                      <p className="flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                        {event.event_date}{event.event_time ? ` · ${event.event_time}` : ""}
                      </p>
                    )}
                    {event.venue_name && (
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{event.venue_name}</span>
                      </p>
                    )}
                    <p className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 shrink-0" />
                      {event.guest_count_expected
                        ? `${event.guest_count_expected} expected guests`
                        : "Guest count not set"}
                    </p>
                    {(event.gate_name || event.zone) && (
                      <p className="font-semibold text-gold-300">
                        Your post: {[event.gate_name, event.zone].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => router.push(`/events/${event.id}/kiosk`)}
                    className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gold-500 px-4 py-3 text-sm font-black text-navy-950 transition hover:bg-gold-600 active:scale-[0.98]"
                  >
                    <ScanLine className="h-5 w-5" /> Open Gate Kiosk
                  </button>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
