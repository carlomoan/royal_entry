"use client";
// Public ticket sales: pick a ticket type, hold it for five minutes, then check out.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle, ArrowLeft, CalendarDays, CheckCircle2, Clock3, CreditCard,
  Loader2, MapPin, Minus, Plus, Ticket,
} from "lucide-react";
import api from "@/lib/api";
import { Button, Input, Select } from "@/components/ui";
import { cn, formatDate, formatTZS } from "@/lib/utils";

type TicketType = {
  id: string;
  name: string;
  description?: string | null;
  price_tsh: number;
  quantity_total: number;
  quantity_sold: number;
  zone?: string | null;
  is_active: boolean;
};

type Hold = {
  hold_id: string;
  expires_at: string;
  ticket_type: TicketType;
  quantity: number;
};

type CheckoutResult = {
  order_id: string;
  order_number: string;
  tickets: number;
};

type VenueInfo = {
  title: string;
  venue?: string | null;
  event_date?: string | null;
};

function errorMessage(error: any, fallback: string): string {
  return (
    error?.response?.data?.error?.message ??
    error?.response?.data?.message ??
    error?.message ??
    fallback
  );
}

function makeSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function PublicTicketsPage() {
  const router = useRouter();
  const eventId = typeof router.query.event === "string" ? router.query.event : undefined;
  const [sessionId] = useState(makeSessionId);
  const [selectedTypeId, setSelectedTypeId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [hold, setHold] = useState<Hold | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [holdExpired, setHoldExpired] = useState(false);
  const [selectionError, setSelectionError] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [order, setOrder] = useState<CheckoutResult | null>(null);

  const { data: venue } = useQuery<VenueInfo>({
    queryKey: ["public-event-venue", eventId],
    queryFn: async () =>
      (await api.get(`/public/w/${encodeURIComponent(eventId!)}`)).data.data as VenueInfo,
    enabled: !!eventId,
    retry: false,
  });

  const {
    data: ticketTypes = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<TicketType[]>({
    queryKey: ["public-ticket-types", eventId],
    queryFn: async () => {
      // The shared client redirects to /login on 401. Anonymous visitors should
      // instead see the "sales not opened" message, so skip that redirect here.
      const res = await api.get(`/events/${encodeURIComponent(eventId!)}/ticket-types`, {
        _retry: true,
      } as any);
      return (res.data?.data ?? []) as TicketType[];
    },
    enabled: !!eventId,
    retry: false,
  });

  useEffect(() => {
    if (!hold) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hold]);

  const secondsLeft = hold
    ? Math.max(0, Math.ceil((new Date(hold.expires_at).getTime() - now) / 1000))
    : 0;

  useEffect(() => {
    if (hold && secondsLeft <= 0) {
      setHold(null);
      setHoldExpired(true);
      setCheckoutError("Your reservation expired. Please select your tickets again.");
    }
  }, [hold, secondsLeft]);

  const selectedType = ticketTypes.find((type) => type.id === selectedTypeId) ?? null;
  const availableFor = (type: TicketType) =>
    Math.max(0, type.quantity_total - type.quantity_sold);
  const maxQuantity = selectedType ? Math.min(20, availableFor(selectedType)) : 0;

  const holdMutation = useMutation({
    mutationFn: async () => {
      if (!eventId || !selectedType) throw new Error("Select a ticket type first");
      const res = await api.post(
        `/public/events/${encodeURIComponent(eventId)}/ticket-holds`,
        { ticket_type_id: selectedType.id, quantity, session_id: sessionId }
      );
      return {
        hold_id: res.data.data.hold_id,
        expires_at: res.data.data.expires_at,
        ticket_type: selectedType,
        quantity,
      } as Hold;
    },
    onSuccess: (nextHold) => {
      setHold(nextHold);
      setHoldExpired(false);
      setSelectionError("");
      setCheckoutError("");
    },
    onError: (e: any) =>
      setSelectionError(errorMessage(e, "Could not reserve tickets. Please try again.")),
  });

  const checkoutMutation = useMutation({
    mutationFn: async (payload: {
      customer_name: string;
      customer_phone: string;
      customer_email?: string;
      payment_method: string;
      payment_reference?: string;
    }) => {
      if (!eventId || !hold) throw new Error("No active reservation");
      const res = await api.post(
        `/public/events/${encodeURIComponent(eventId)}/checkout`,
        { hold_id: hold.hold_id, ...payload }
      );
      return res.data.data as CheckoutResult;
    },
    onSuccess: (result) => {
      setOrder(result);
      setHold(null);
      setHoldExpired(false);
      setCheckoutError("");
    },
    onError: (e: any) => {
      const message = errorMessage(e, "Checkout failed. Please try again.");
      if (/expired/i.test(message)) {
        setHold(null);
        setHoldExpired(true);
      }
      setCheckoutError(message);
    },
  });

  const handleCheckout = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    checkoutMutation.mutate({
      customer_name: (form.elements.namedItem("customer_name") as HTMLInputElement).value.trim(),
      customer_phone: (form.elements.namedItem("customer_phone") as HTMLInputElement).value.trim(),
      customer_email:
        (form.elements.namedItem("customer_email") as HTMLInputElement).value.trim() || undefined,
      payment_method: (form.elements.namedItem("payment_method") as HTMLSelectElement).value,
      payment_reference:
        (form.elements.namedItem("payment_reference") as HTMLInputElement).value.trim() || undefined,
    });
  };

  const resetPurchase = () => {
    setOrder(null);
    setSelectedTypeId("");
    setQuantity(1);
    setHoldExpired(false);
    setSelectionError("");
    setCheckoutError("");
  };

  if (!eventId || isLoading) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-3 bg-navy-950 p-6 text-white">
        <Loader2 className="h-9 w-9 animate-spin text-gold-500" />
        <p className="text-sm text-slate-300">Loading ticket sales…</p>
      </div>
    );
  }

  if (isError) {
    const salesClosed = (error as any)?.response?.status === 401;
    return (
      <div className="flex min-h-[70vh] items-center justify-center bg-navy-950 p-4">
        <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-white p-6 text-center shadow-2xl">
          <AlertCircle className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-3 text-xl font-bold text-navy-950">
            {salesClosed ? "Ticket sales are not open yet" : "Tickets could not be loaded"}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {salesClosed
              ? "Ticket sales must be opened by the organizer before tickets can be purchased. Please check back later."
              : errorMessage(error, "Please try again in a moment.")}
          </p>
          <Button className="mt-5" variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-[70vh] bg-gradient-to-b from-navy-950 via-navy-900 to-navy-950 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="flex items-start gap-3 text-white">
          <button
            type="button"
            onClick={() => router.back()}
            className="mt-1 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-white/10 transition hover:bg-white/20"
            aria-label="Go back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold-400">
              RoyalEntry Tickets
            </p>
            <h1 className="mt-1 break-words text-2xl font-black sm:text-3xl">
              {venue?.title ?? "Event tickets"}
            </h1>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-300">
              {venue?.event_date && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="h-4 w-4 text-gold-400" />
                  {formatDate(venue.event_date)}
                </span>
              )}
              {venue?.venue && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-gold-400" />
                  {venue.venue}
                </span>
              )}
            </div>
          </div>
        </header>

        {holdExpired && !hold && !order && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>
              Your reservation expired after 5 minutes and the tickets were released. Please
              select your tickets again to continue.
            </span>
          </div>
        )}

        {order ? (
          <section className="rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-2xl sm:p-8">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h2 className="mt-3 text-xl font-black text-navy-950 sm:text-2xl">You&apos;re booked!</h2>
            <p className="mt-1 text-sm text-slate-600">
              {order.tickets} ticket{order.tickets === 1 ? "" : "s"} confirmed for{" "}
              {venue?.title ?? "the event"}.
            </p>
            <div className="mx-auto mt-5 max-w-sm rounded-xl bg-navy-950 p-4 text-white">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">
                Order number
              </p>
              <p className="mt-1 break-all font-mono text-xl font-bold text-gold-400">
                {order.order_number}
              </p>
            </div>
            <Button className="mt-6" variant="outline" onClick={resetPurchase}>
              Buy more tickets
            </Button>
          </section>
        ) : (
          <>
            <section className="rounded-2xl border border-white/10 bg-white p-5 shadow-2xl sm:p-6">
              <div className="mb-4 flex items-center gap-2">
                <Ticket className="h-5 w-5 text-gold-600" />
                <h2 className="text-lg font-bold text-navy-950">Choose your tickets</h2>
              </div>

              {ticketTypes.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
                  No ticket types have been added for this event yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {ticketTypes.map((type) => {
                    const available = availableFor(type);
                    const unavailable = available <= 0 || !type.is_active;
                    const selected = selectedTypeId === type.id;
                    return (
                      <button
                        key={type.id}
                        type="button"
                        disabled={unavailable || !!hold}
                        onClick={() => {
                          setSelectedTypeId(type.id);
                          setQuantity(1);
                          setSelectionError("");
                        }}
                        className={cn(
                          "w-full rounded-xl border p-4 text-left transition",
                          selected
                            ? "border-gold-500 bg-gold-50 ring-2 ring-gold-200"
                            : "border-slate-200 hover:border-gold-300",
                          unavailable && "cursor-not-allowed opacity-60"
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-navy-950">{type.name}</p>
                            {type.description && (
                              <p className="mt-0.5 text-xs text-slate-500">{type.description}</p>
                            )}
                            <p className="mt-1 text-xs text-slate-500">
                              {type.zone ? `Zone ${type.zone} · ` : ""}
                              {available} of {type.quantity_total} available
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-base font-black text-navy-950">
                              {formatTZS(type.price_tsh)}
                            </p>
                            {unavailable && (
                              <p className="text-[11px] font-semibold text-rose-600">
                                {type.is_active ? "Sold out" : "Sales closed"}
                              </p>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-5">
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-slate-600">Quantity</p>
                  <div className="inline-flex items-center rounded-lg border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                      disabled={quantity <= 1 || !!hold}
                      className="p-2 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-10 text-center font-bold text-navy-950">{quantity}</span>
                    <button
                      type="button"
                      onClick={() => setQuantity((value) => Math.min(maxQuantity, value + 1))}
                      disabled={!selectedType || quantity >= maxQuantity || !!hold}
                      className="p-2 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-slate-500">Total</p>
                  <p className="text-xl font-black text-navy-950">
                    {formatTZS((selectedType?.price_tsh ?? 0) * quantity)}
                  </p>
                </div>
              </div>

              {selectionError && (
                <p className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  {selectionError}
                </p>
              )}

              <Button
                className="mt-4 w-full"
                disabled={!selectedType || maxQuantity < 1 || !!hold}
                isLoading={holdMutation.isPending}
                onClick={() => holdMutation.mutate()}
              >
                <Ticket className="h-4 w-4" /> Reserve for 5 minutes
              </Button>
            </section>

            {hold && (
              <section className="rounded-2xl border border-gold-300 bg-white p-5 shadow-2xl sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-navy-950 p-4 text-white">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                      Reserved: {hold.quantity} × {hold.ticket_type.name}
                    </p>
                    <p className="mt-1 text-lg font-black text-white">
                      {formatTZS(hold.ticket_type.price_tsh * hold.quantity)}
                    </p>
                  </div>
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-lg px-3 py-2 font-mono text-lg font-bold",
                      secondsLeft <= 60
                        ? "bg-rose-500/20 text-rose-200"
                        : "bg-gold-500/20 text-gold-300"
                    )}
                  >
                    <Clock3 className="h-5 w-5" />
                    {formatCountdown(secondsLeft)}
                  </div>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  Complete checkout before the timer runs out, otherwise your tickets are released.
                </p>

                <form onSubmit={handleCheckout} className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input label="Full name" name="customer_name" required placeholder="Your name" />
                    <Input
                      label="Phone number"
                      name="customer_phone"
                      type="tel"
                      required
                      placeholder="07XXXXXXXX"
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input label="Email (optional)" name="customer_email" type="email" />
                    <Select label="Payment method" name="payment_method" defaultValue="mpesa">
                      <option value="mpesa">M-Pesa</option>
                      <option value="airtel_money">Airtel Money</option>
                      <option value="tigo_pesa">Tigo Pesa</option>
                      <option value="card">Card</option>
                      <option value="bank_transfer">Bank transfer</option>
                      <option value="cash">Cash</option>
                    </Select>
                  </div>
                  <Input
                    label="Payment reference (optional)"
                    name="payment_reference"
                    placeholder="e.g. M-Pesa receipt number"
                  />
                  {checkoutError && (
                    <p className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                      {checkoutError}
                    </p>
                  )}
                  <Button type="submit" className="w-full" isLoading={checkoutMutation.isPending}>
                    <CreditCard className="h-4 w-4" /> Pay &amp; confirm tickets
                  </Button>
                </form>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
