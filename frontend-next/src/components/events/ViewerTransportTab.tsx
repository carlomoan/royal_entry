"use client";
// Viewer pass administration and the event transport trip (seats, boarding, manifest).
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bus, CheckCircle2, ExternalLink, Info, Plus, RefreshCw, Ticket, Users,
} from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { Badge, Button, Card, Input, Modal, Select } from "@/components/ui";

type ViewerPass = {
  id: string;
  pass_code: string;
  holder_name: string;
  email: string | null;
  device_limit: number;
  devices: unknown;
  status: string;
};

type Trip = {
  id: string;
  route_from: string;
  route_to: string;
  departure_at: string | null;
  arrival_at: string | null;
  vehicle_registration: string | null;
  driver_name: string | null;
  capacity: number;
  status: string;
};

type Seat = {
  id: string;
  seat_number: string;
  status: string;
  passenger_name: string | null;
  passenger_phone: string | null;
  boarded_at: string | null;
};

type ManifestRow = {
  seat_number: string;
  status: string;
  passenger_name: string | null;
  passenger_phone: string | null;
  boarded_at: string | null;
  gate: string | null;
};

type TripForm = {
  route_from: string;
  route_to: string;
  departure_at: string;
  arrival_at: string;
  vehicle_registration: string;
  driver_name: string;
  driver_phone: string;
  capacity: string;
};

type SellForm = {
  passenger_name: string;
  passenger_phone: string;
  price_tsh: string;
  payment_method: string;
};

type BoardForm = { seat_number: string; ticket_code: string; gate: string };
type BoardPayload = { seat_number?: string; ticket_code?: string; gate?: string };

const EMPTY_TRIP_FORM: TripForm = {
  route_from: "", route_to: "", departure_at: "", arrival_at: "",
  vehicle_registration: "", driver_name: "", driver_phone: "", capacity: "",
};
const EMPTY_SELL_FORM: SellForm = {
  passenger_name: "", passenger_phone: "", price_tsh: "", payment_method: "cash",
};
const EMPTY_BOARD_FORM: BoardForm = { seat_number: "", ticket_code: "", gate: "" };

function listFrom(payload: any): any[] {
  const data = payload?.data ?? payload;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function errorMessage(error: any, fallback: string): string {
  return error?.response?.data?.error?.message
    ?? error?.response?.data?.message
    ?? error?.message
    ?? fallback;
}

function successMessage(payload: any, fallback: string): string {
  return payload?.message ?? payload?.data?.message ?? fallback;
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function toRfc3339(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function deviceCount(devices: unknown): number {
  if (Array.isArray(devices)) return devices.length;
  const n = Number(devices);
  return Number.isFinite(n) ? n : 0;
}

function seatStyle(status: string): string {
  switch (status) {
    case "boarded":
      return "border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-200";
    case "sold":
    case "reserved":
      return "border-gold-300 bg-gold-100 text-gold-800 hover:bg-gold-200";
    default:
      return "border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200";
  }
}

function SectionTitle({ icon: Icon, title, description }: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-800">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">{title}</h3>
        <p className="mt-0.5 break-words text-xs text-slate-500">{description}</p>
      </div>
    </div>
  );
}

export default function ViewerTransportTab({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const [tripForm, setTripForm] = useState<TripForm>(EMPTY_TRIP_FORM);
  const [sellForm, setSellForm] = useState<SellForm>(EMPTY_SELL_FORM);
  const [boardForm, setBoardForm] = useState<BoardForm>(EMPTY_BOARD_FORM);
  const [selectedSeat, setSelectedSeat] = useState<Seat | null>(null);
  const [modalGate, setModalGate] = useState("");

  const { data: passes = [], isLoading: passesLoading } = useQuery<ViewerPass[]>({
    queryKey: ["event-viewer-passes", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/viewer-passes`)).data) as ViewerPass[],
    enabled: !!eventId,
  });

  const { data: trip, isLoading: tripLoading, isError: tripError } = useQuery<Trip | null>({
    queryKey: ["event-trip", eventId],
    queryFn: async () => {
      try {
        return ((await api.get(`/events/${eventId}/trip`)).data?.data ?? null) as Trip | null;
      } catch (error: any) {
        // No trip configured yet is an expected 404 from the backend.
        if (error?.response?.status === 404) return null;
        throw error;
      }
    },
    enabled: !!eventId,
  });

  const { data: seats = [], isLoading: seatsLoading } = useQuery<Seat[]>({
    queryKey: ["event-trip-seats", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/trip/seats`)).data) as Seat[],
    enabled: !!eventId && !!trip,
  });

  const { data: manifest = [], isLoading: manifestLoading } = useQuery<ManifestRow[]>({
    queryKey: ["event-trip-manifest", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/trip/manifest`)).data) as ManifestRow[],
    enabled: !!eventId && !!trip,
  });

  const invalidatePasses = () => qc.invalidateQueries({ queryKey: ["event-viewer-passes", eventId] });
  const invalidateTripData = () => {
    qc.invalidateQueries({ queryKey: ["event-trip", eventId] });
    qc.invalidateQueries({ queryKey: ["event-trip-seats", eventId] });
    qc.invalidateQueries({ queryKey: ["event-trip-manifest", eventId] });
  };

  const revokeMutation = useMutation({
    mutationFn: (passId: string) => api.post(`/events/${eventId}/viewer-passes/${passId}/revoke`),
    onSuccess: (res) => {
      invalidatePasses();
      toast.success(successMessage(res.data, "Viewer pass revoked"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to revoke viewer pass")),
  });

  const createTripMutation = useMutation({
    mutationFn: (payload: {
      route_from: string; route_to: string; departure_at: string; arrival_at: string | null;
      vehicle_registration: string | null; driver_name: string | null;
      driver_phone: string | null; capacity: number;
    }) => api.post(`/events/${eventId}/trip`, payload),
    onSuccess: (res) => {
      invalidateTripData();
      setTripForm(EMPTY_TRIP_FORM);
      toast.success(successMessage(res.data, "Trip created"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to create trip")),
  });

  const generateSeatsMutation = useMutation({
    mutationFn: () => api.post(`/events/${eventId}/trip/seats/generate`),
    onSuccess: (res) => {
      invalidateTripData();
      const created = res.data?.data?.created;
      toast.success(successMessage(
        res.data,
        created === undefined ? "Seats generated" : `${created} seat(s) generated`,
      ));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to generate seats")),
  });

  const sellSeatMutation = useMutation({
    mutationFn: ({ seatId, payload }: {
      seatId: string;
      payload: { passenger_name: string; passenger_phone: string; price_tsh?: number; payment_method?: string };
    }) => api.post(`/events/${eventId}/trip/seats/${seatId}/sell`, payload),
    onSuccess: (res) => {
      invalidateTripData();
      setSelectedSeat(null);
      setSellForm(EMPTY_SELL_FORM);
      const order = res.data?.data?.order_number;
      toast.success(successMessage(res.data, order ? `Seat sold — ${order}` : "Seat sold"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to sell seat")),
  });

  const boardMutation = useMutation({
    mutationFn: (payload: BoardPayload) => api.post(`/events/${eventId}/trip/board`, payload),
    onSuccess: (res) => {
      invalidateTripData();
      setSelectedSeat(null);
      setModalGate("");
      setBoardForm(EMPTY_BOARD_FORM);
      toast.success(successMessage(res.data, "Passenger boarded"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to board passenger")),
  });

  const handleCreateTrip = (event: FormEvent) => {
    event.preventDefault();
    if (!tripForm.route_from.trim() || !tripForm.route_to.trim()) {
      toast.error("Route from and to are required");
      return;
    }
    const capacity = Number(tripForm.capacity);
    if (!Number.isInteger(capacity) || capacity <= 0) {
      toast.error("Capacity must be a positive whole number");
      return;
    }
    const departure = toRfc3339(tripForm.departure_at);
    if (!departure) {
      toast.error("A valid departure date and time is required");
      return;
    }
    const arrival = tripForm.arrival_at ? toRfc3339(tripForm.arrival_at) : null;
    if (tripForm.arrival_at && !arrival) {
      toast.error("Invalid arrival date and time");
      return;
    }
    createTripMutation.mutate({
      route_from: tripForm.route_from.trim(),
      route_to: tripForm.route_to.trim(),
      departure_at: departure,
      arrival_at: arrival,
      vehicle_registration: tripForm.vehicle_registration.trim() || null,
      driver_name: tripForm.driver_name.trim() || null,
      driver_phone: tripForm.driver_phone.trim() || null,
      capacity,
    });
  };

  const openSeat = (seat: Seat) => {
    setSelectedSeat(seat);
    setSellForm(EMPTY_SELL_FORM);
    setModalGate("");
  };

  const handleSellSeat = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedSeat) return;
    if (!sellForm.passenger_name.trim()) {
      toast.error("Passenger name is required");
      return;
    }
    const price = sellForm.price_tsh.trim() === "" ? undefined : Number(sellForm.price_tsh);
    if (price !== undefined && (!Number.isFinite(price) || price < 0)) {
      toast.error("Price must be a non-negative number");
      return;
    }
    sellSeatMutation.mutate({
      seatId: selectedSeat.id,
      payload: {
        passenger_name: sellForm.passenger_name.trim(),
        passenger_phone: sellForm.passenger_phone.trim(),
        ...(price !== undefined ? { price_tsh: price } : {}),
        payment_method: sellForm.payment_method,
      },
    });
  };

  const handleBoard = (event: FormEvent) => {
    event.preventDefault();
    if (!boardForm.seat_number.trim() && !boardForm.ticket_code.trim()) {
      toast.error("Provide a seat number or ticket code");
      return;
    }
    boardMutation.mutate({
      ...(boardForm.seat_number.trim() ? { seat_number: boardForm.seat_number.trim() } : {}),
      ...(boardForm.ticket_code.trim() ? { ticket_code: boardForm.ticket_code.trim() } : {}),
      ...(boardForm.gate.trim() ? { gate: boardForm.gate.trim() } : {}),
    });
  };

  const boardedCount = seats.filter((s) => s.status === "boarded").length;
  const soldCount = seats.filter((s) => s.status === "sold" || s.status === "reserved").length;

  return (
    <div className="space-y-6">
      {/* 1. Viewer passes */}
      <Card>
        <SectionTitle
          icon={Users}
          title="Viewer Passes"
          description="Paid remote-viewing passes for this event. Device limits are enforced at activation."
        />
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-navy-100 bg-navy-50/60 p-3 text-xs text-navy-800">
          <Info className="h-4 w-4 flex-shrink-0" />
          <span className="break-words">
            Share the public purchase page with viewers:{" "}
            <a
              href={`/watch/${eventId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 break-all font-semibold text-gold-700 underline hover:text-gold-800"
            >
              /watch/{eventId} <ExternalLink className="h-3 w-3" />
            </a>
          </span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Pass code</th>
                <th className="px-3 py-2">Holder</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Devices</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {passesLoading ? (
                <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">Loading viewer passes…</td></tr>
              ) : passes.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">No viewer passes purchased yet.</td></tr>
              ) : passes.map((pass) => (
                <tr key={pass.id} className="border-t border-slate-100 align-top">
                  <td className="break-all px-3 py-2 font-mono font-semibold text-slate-800">{pass.pass_code}</td>
                  <td className="break-words px-3 py-2 text-slate-700">{pass.holder_name || "—"}</td>
                  <td className="break-all px-3 py-2 text-slate-600">{pass.email || "—"}</td>
                  <td className="break-words px-3 py-2 text-slate-600">
                    {deviceCount(pass.devices)} / {pass.device_limit ?? 1}
                  </td>
                  <td className="px-3 py-2">
                    <Badge
                      label={pass.status || "unknown"}
                      variant={pass.status === "active" ? "green" : pass.status === "revoked" ? "rose" : "slate"}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="border-rose-200 text-rose-600 hover:bg-rose-50"
                      disabled={pass.status === "revoked" || revokeMutation.isPending}
                      onClick={() => {
                        if (window.confirm(`Revoke viewer pass ${pass.pass_code}?`)) {
                          revokeMutation.mutate(pass.id);
                        }
                      }}
                    >
                      Revoke
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 2. Transport trip */}
      <Card>
        <SectionTitle
          icon={Bus}
          title="Transport Trip"
          description="Set up the bus trip, sell seats, board passengers and review the passenger manifest."
        />

        {tripLoading ? (
          <p className="py-4 text-sm text-slate-400">Loading trip…</p>
        ) : tripError ? (
          <p className="break-words py-4 text-sm text-rose-600">Could not load the trip. Please try again.</p>
        ) : !trip ? (
          <form onSubmit={handleCreateTrip} className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
            <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
              <Plus className="h-4 w-4 text-gold-600" /> Create a trip
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Input
                label="Route from"
                placeholder="Dar es Salaam"
                value={tripForm.route_from}
                onChange={(e) => setTripForm({ ...tripForm, route_from: e.target.value })}
              />
              <Input
                label="Route to"
                placeholder="Arusha"
                value={tripForm.route_to}
                onChange={(e) => setTripForm({ ...tripForm, route_to: e.target.value })}
              />
              <Input
                label="Capacity"
                type="number"
                min={1}
                placeholder="50"
                value={tripForm.capacity}
                onChange={(e) => setTripForm({ ...tripForm, capacity: e.target.value })}
              />
              <Input
                label="Departure"
                type="datetime-local"
                value={tripForm.departure_at}
                onChange={(e) => setTripForm({ ...tripForm, departure_at: e.target.value })}
              />
              <Input
                label="Arrival (optional)"
                type="datetime-local"
                value={tripForm.arrival_at}
                onChange={(e) => setTripForm({ ...tripForm, arrival_at: e.target.value })}
              />
              <Input
                label="Vehicle registration"
                placeholder="T 123 ABC"
                value={tripForm.vehicle_registration}
                onChange={(e) => setTripForm({ ...tripForm, vehicle_registration: e.target.value })}
              />
              <Input
                label="Driver name"
                placeholder="Driver full name"
                value={tripForm.driver_name}
                onChange={(e) => setTripForm({ ...tripForm, driver_name: e.target.value })}
              />
              <Input
                label="Driver phone"
                placeholder="0755 000 000"
                value={tripForm.driver_phone}
                onChange={(e) => setTripForm({ ...tripForm, driver_phone: e.target.value })}
              />
              <div className="flex items-end">
                <Button type="submit" isLoading={createTripMutation.isPending} className="w-full">
                  <Bus className="h-4 w-4" /> Create trip
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <div className="space-y-6">
            <div className="rounded-lg border border-navy-100 bg-navy-50/50 p-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h4 className="break-words text-base font-bold text-navy-900">
                  {trip.route_from} → {trip.route_to}
                </h4>
                <Badge label={trip.status || "unknown"} variant={trip.status === "active" ? "green" : "slate"} />
              </div>
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { label: "Departure", value: formatDateTime(trip.departure_at) },
                  { label: "Arrival", value: formatDateTime(trip.arrival_at) },
                  { label: "Vehicle", value: trip.vehicle_registration || "—" },
                  { label: "Driver", value: trip.driver_name || "—" },
                  { label: "Capacity", value: String(trip.capacity ?? 0) },
                  { label: "Seats", value: `${soldCount} sold · ${boardedCount} boarded` },
                ].map(({ label, value }) => (
                  <div key={label} className="rounded-lg bg-white p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
                    <p className="mt-1 break-words font-semibold text-slate-800">{value}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Seat map */}
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-700">
                  <Ticket className="h-4 w-4 text-gold-600" /> Seat map
                </h4>
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={generateSeatsMutation.isPending}
                  onClick={() => generateSeatsMutation.mutate()}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Generate seats
                </Button>
              </div>
              <div className="mb-3 flex flex-wrap gap-4 text-xs text-slate-500">
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-slate-200 bg-slate-100" /> Available</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-gold-300 bg-gold-100" /> Sold</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-100" /> Boarded</span>
              </div>
              {seatsLoading ? (
                <p className="py-4 text-sm text-slate-400">Loading seats…</p>
              ) : seats.length === 0 ? (
                <p className="break-words rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-400">
                  No seats yet. Generate seats from the trip capacity to start selling.
                </p>
              ) : (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-8 lg:grid-cols-10">
                  {seats.map((seat) => (
                    <button
                      key={seat.id}
                      type="button"
                      title={seat.passenger_name ? `${seat.seat_number} — ${seat.passenger_name} (${seat.status})` : `Seat ${seat.seat_number} (${seat.status})`}
                      onClick={() => openSeat(seat)}
                      className={`flex min-h-[52px] flex-col items-center justify-center rounded-lg border px-1 py-2 text-xs font-bold transition ${seatStyle(seat.status)}`}
                    >
                      <span className="break-words">{seat.seat_number}</span>
                      <span className="mt-0.5 text-[10px] font-medium capitalize">{seat.status}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Boarding form */}
            <form onSubmit={handleBoard} className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
              <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
                <CheckCircle2 className="h-4 w-4 text-gold-600" /> Board a passenger
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Input
                  label="Seat number"
                  placeholder="12"
                  value={boardForm.seat_number}
                  onChange={(e) => setBoardForm({ ...boardForm, seat_number: e.target.value })}
                />
                <Input
                  label="Ticket code"
                  placeholder="TRIP-…"
                  value={boardForm.ticket_code}
                  onChange={(e) => setBoardForm({ ...boardForm, ticket_code: e.target.value })}
                />
                <Input
                  label="Gate"
                  placeholder="Main gate"
                  value={boardForm.gate}
                  onChange={(e) => setBoardForm({ ...boardForm, gate: e.target.value })}
                />
                <div className="flex items-end">
                  <Button type="submit" isLoading={boardMutation.isPending} className="w-full">
                    <CheckCircle2 className="h-4 w-4" /> Board
                  </Button>
                </div>
              </div>
              <p className="mt-2 break-words text-xs text-slate-400">
                Enter a seat number or a ticket code. Only sold or reserved seats can be boarded.
              </p>
            </form>

            {/* Manifest */}
            <div>
              <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-700">
                <Users className="h-4 w-4 text-gold-600" /> Passenger manifest
              </h4>
              <div className="overflow-x-auto rounded-lg border border-slate-100">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Seat</th>
                      <th className="px-3 py-2">Passenger</th>
                      <th className="px-3 py-2">Phone</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Boarded at</th>
                      <th className="px-3 py-2">Gate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {manifestLoading ? (
                      <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">Loading manifest…</td></tr>
                    ) : manifest.length === 0 ? (
                      <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">No passengers listed yet.</td></tr>
                    ) : manifest.map((row, index) => (
                      <tr key={`${row.seat_number}-${index}`} className="border-t border-slate-100 align-top">
                        <td className="break-words px-3 py-2 font-semibold text-slate-800">{row.seat_number}</td>
                        <td className="break-words px-3 py-2 text-slate-700">{row.passenger_name || "—"}</td>
                        <td className="break-all px-3 py-2 text-slate-600">{row.passenger_phone || "—"}</td>
                        <td className="px-3 py-2">
                          <Badge
                            label={row.status || "unknown"}
                            variant={row.status === "boarded" ? "green" : row.status === "sold" ? "gold" : "slate"}
                          />
                        </td>
                        <td className="break-words px-3 py-2 text-slate-600">{formatDateTime(row.boarded_at)}</td>
                        <td className="break-words px-3 py-2 text-slate-600">{row.gate || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* Seat action modal */}
      <Modal
        isOpen={!!selectedSeat}
        onClose={() => setSelectedSeat(null)}
        title={`Seat ${selectedSeat?.seat_number ?? ""}`}
      >
        {selectedSeat && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <Badge label={selectedSeat.status || "unknown"} variant={selectedSeat.status === "boarded" ? "green" : "gold"} />
              <span className="break-words">
                {selectedSeat.passenger_name ? `Passenger: ${selectedSeat.passenger_name}` : "No passenger assigned yet"}
              </span>
            </div>

            <form onSubmit={handleSellSeat} className="space-y-3">
              <h4 className="text-sm font-bold text-slate-700">Sell this seat</h4>
              <Input
                label="Passenger name"
                value={sellForm.passenger_name}
                onChange={(e) => setSellForm({ ...sellForm, passenger_name: e.target.value })}
              />
              <Input
                label="Passenger phone"
                value={sellForm.passenger_phone}
                onChange={(e) => setSellForm({ ...sellForm, passenger_phone: e.target.value })}
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Price (TZS)"
                  type="number"
                  min={0}
                  value={sellForm.price_tsh}
                  onChange={(e) => setSellForm({ ...sellForm, price_tsh: e.target.value })}
                />
                <Select
                  label="Payment method"
                  value={sellForm.payment_method}
                  onChange={(e) => setSellForm({ ...sellForm, payment_method: e.target.value })}
                >
                  <option value="cash">Cash</option>
                  <option value="mpesa">M-Pesa</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="other">Other</option>
                </Select>
              </div>
              <Button
                type="submit"
                isLoading={sellSeatMutation.isPending}
                disabled={selectedSeat.status === "boarded"}
                className="w-full"
              >
                <Ticket className="h-4 w-4" /> Sell seat
              </Button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                boardMutation.mutate({
                  seat_number: selectedSeat.seat_number,
                  ...(modalGate.trim() ? { gate: modalGate.trim() } : {}),
                });
              }}
              className="space-y-3 border-t border-slate-100 pt-5"
            >
              <h4 className="text-sm font-bold text-slate-700">Board this seat</h4>
              <Input
                label="Gate"
                placeholder="Main gate"
                value={modalGate}
                onChange={(e) => setModalGate(e.target.value)}
              />
              <Button
                type="submit"
                variant="secondary"
                isLoading={boardMutation.isPending}
                disabled={selectedSeat.status === "available" || selectedSeat.status === "boarded"}
                className="w-full"
              >
                <CheckCircle2 className="h-4 w-4" /> Board passenger
              </Button>
              {selectedSeat.status === "available" && (
                <p className="break-words text-xs text-slate-400">Sell the seat before boarding this passenger.</p>
              )}
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
