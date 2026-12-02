"use client";
// Gates/zones, edge hub sync info, registrations, badges and staff zone assignment.
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Award, BadgeCheck, Ban, CheckCircle2, ClipboardCheck, Copy, DoorOpen,
  ExternalLink, MapPin, Pencil, Plus, Radio, Trash2, Users,
} from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { formatDate } from "@/lib/utils";
import { Badge, Button, Card, Input, Modal, Select, Textarea } from "@/components/ui";

type Gate = {
  id: string;
  name: string;
  zone: string | null;
  capacity: number | null;
  scans: number;
  occupancy_percent: number;
  is_open: boolean;
  notes: string | null;
};

type Registration = {
  id: string;
  reference: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  organization: string | null;
  role: string | null;
  status: string;
  created_at: string | null;
};

type BadgeRecord = {
  id: string;
  badge_number: string;
  holder_name: string;
  category: string | null;
  zone: string | null;
  printed_at: string | null;
};

type StaffMember = {
  id: string;
  event_id: string;
  user_id: string;
  user_email: string;
  user_full_name: string;
  user_role: string;
  created_at: string;
  gate_id?: string | null;
  zone?: string | null;
};

type CertificateRecord = {
  id: string;
  certificate_code: string;
  recipient_name: string;
  program: string | null;
  issued_at: string | null;
  status: string;
};

type GateForm = {
  name: string;
  zone: string;
  capacity: string;
  is_open: boolean;
  notes: string;
};

type ZoneDraft = { gate_id: string; zone: string };

const EMPTY_GATE_FORM: GateForm = { name: "", zone: "", capacity: "", is_open: true, notes: "" };

function listFrom(payload: any): any[] {
  const data = payload?.data ?? payload;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function errorMessage(error: any, fallback: string): string {
  return error?.response?.data?.error?.message ?? error?.response?.data?.message ?? error?.message ?? fallback;
}

function successMessage(payload: any, fallback: string): string {
  return payload?.message ?? payload?.data?.message ?? fallback;
}

function gatePayload(form: GateForm) {
  return {
    name: form.name.trim(),
    zone: form.zone.trim() || null,
    capacity: form.capacity.trim() === "" ? null : Number(form.capacity),
    is_open: form.is_open,
    notes: form.notes.trim() || null,
  };
}

function validGateForm(form: GateForm): boolean {
  if (!form.name.trim()) {
    toast.error("Gate name is required");
    return false;
  }
  if (form.capacity.trim() !== "" && (!Number.isFinite(Number(form.capacity)) || Number(form.capacity) < 0)) {
    toast.error("Capacity must be a positive number");
    return false;
  }
  return true;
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

export default function GatesZonesTab({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const [createForm, setCreateForm] = useState<GateForm>(EMPTY_GATE_FORM);
  const [editingGate, setEditingGate] = useState<Gate | null>(null);
  const [editForm, setEditForm] = useState<GateForm>(EMPTY_GATE_FORM);
  const [zoneDrafts, setZoneDrafts] = useState<Record<string, ZoneDraft>>({});
  const [certificateForm, setCertificateForm] = useState({ recipient_name: "", program: "" });
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  const { data: gates = [], isLoading: gatesLoading } = useQuery<Gate[]>({
    queryKey: ["event-gates", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/gates`)).data) as Gate[],
    enabled: !!eventId,
  });
  const { data: usedTickets = [], isLoading: usedTicketsLoading } = useQuery<string[]>({
    queryKey: ["event-used-tickets", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/edge/used-tickets`)).data) as string[],
    enabled: !!eventId,
  });
  const { data: registrations = [], isLoading: registrationsLoading } = useQuery<Registration[]>({
    queryKey: ["event-registrations", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/registrations`)).data) as Registration[],
    enabled: !!eventId,
  });
  const { data: badges = [], isLoading: badgesLoading } = useQuery<BadgeRecord[]>({
    queryKey: ["event-badges", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/badges`)).data) as BadgeRecord[],
    enabled: !!eventId,
  });
  const { data: staff = [], isLoading: staffLoading } = useQuery<StaffMember[]>({
    queryKey: ["event-staff", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/staff`)).data) as StaffMember[],
    enabled: !!eventId,
  });
  const { data: certificates = [], isLoading: certificatesLoading } = useQuery<CertificateRecord[]>({
    queryKey: ["event-certificates", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/certificates`)).data) as CertificateRecord[],
    enabled: !!eventId,
  });

  useEffect(() => {
    setZoneDrafts((previous) => {
      const next = { ...previous };
      staff.forEach((member) => {
        if (!next[member.user_id]) {
          next[member.user_id] = { gate_id: member.gate_id ?? "", zone: member.zone ?? "" };
        }
      });
      return next;
    });
  }, [staff]);

  const invalidateGates = () => qc.invalidateQueries({ queryKey: ["event-gates", eventId] });

  const createGateMutation = useMutation({
    mutationFn: (payload: ReturnType<typeof gatePayload>) => api.post(`/events/${eventId}/gates`, payload),
    onSuccess: (res) => {
      invalidateGates();
      setCreateForm(EMPTY_GATE_FORM);
      toast.success(successMessage(res.data, "Gate created"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to create gate")),
  });

  const updateGateMutation = useMutation({
    mutationFn: ({ gateId, payload }: { gateId: string; payload: ReturnType<typeof gatePayload> }) =>
      api.put(`/events/${eventId}/gates/${gateId}`, payload),
    onSuccess: (res) => {
      invalidateGates();
      setEditingGate(null);
      toast.success(successMessage(res.data, "Gate updated"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to update gate")),
  });

  const deleteGateMutation = useMutation({
    mutationFn: (gateId: string) => api.delete(`/events/${eventId}/gates/${gateId}`),
    onSuccess: (res) => {
      invalidateGates();
      toast.success(successMessage(res.data, "Gate deleted"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to delete gate")),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ registrationId, status }: { registrationId: string; status: "approved" | "rejected" }) =>
      api.post(`/events/${eventId}/registrations/${registrationId}/review`, { status }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["event-registrations", eventId] });
      qc.invalidateQueries({ queryKey: ["event-badges", eventId] });
      toast.success(successMessage(res.data, "Registration reviewed"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to review registration")),
  });

  const staffZoneMutation = useMutation({
    mutationFn: ({ userId, payload }: { userId: string; payload: { gate_id: string | null; zone: string | null } }) =>
      api.post(`/events/${eventId}/staff/${userId}/zone`, payload),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["event-staff", eventId] });
      toast.success(successMessage(res.data, "Staff zone assignment saved"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to save staff zone assignment")),
  });

  const createCertificateMutation = useMutation({
    mutationFn: (payload: { recipient_name: string; program?: string }) =>
      api.post(`/events/${eventId}/certificates`, payload),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["event-certificates", eventId] });
      const code = res.data?.data?.certificate_code;
      if (code) setIssuedCode(code);
      setCertificateForm({ recipient_name: "", program: "" });
      toast.success(successMessage(res.data, "Certificate issued"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to issue certificate")),
  });

  const revokeCertificateMutation = useMutation({
    mutationFn: (certificateId: string) =>
      api.post(`/events/${eventId}/certificates/${certificateId}/revoke`),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["event-certificates", eventId] });
      toast.success(successMessage(res.data, "Certificate revoked"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to revoke certificate")),
  });

  const handleIssueCertificate = (event: FormEvent) => {
    event.preventDefault();
    if (!certificateForm.recipient_name.trim()) {
      toast.error("Recipient name is required");
      return;
    }
    createCertificateMutation.mutate({
      recipient_name: certificateForm.recipient_name.trim(),
      program: certificateForm.program.trim() || undefined,
    });
  };

  const handleCreateGate = (event: FormEvent) => {
    event.preventDefault();
    if (!validGateForm(createForm)) return;
    createGateMutation.mutate(gatePayload(createForm));
  };

  const handleUpdateGate = (event: FormEvent) => {
    event.preventDefault();
    if (!editingGate || !validGateForm(editForm)) return;
    updateGateMutation.mutate({ gateId: editingGate.id, payload: gatePayload(editForm) });
  };

  const openEditGate = (gate: Gate) => {
    setEditingGate(gate);
    setEditForm({
      name: gate.name ?? "",
      zone: gate.zone ?? "",
      capacity: gate.capacity === null || gate.capacity === undefined ? "" : String(gate.capacity),
      is_open: !!gate.is_open,
      notes: gate.notes ?? "",
    });
  };

  const syncEndpoint = typeof window !== "undefined"
    ? `${window.location.origin}/api/v1/events/${eventId}/edge/sync`
    : `/api/v1/events/${eventId}/edge/sync`;

  const copySyncEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(syncEndpoint);
      toast.success("Sync endpoint copied");
    } catch {
      // Clipboard API is unavailable in some insecure/offline contexts.
      const field = document.createElement("textarea");
      field.value = syncEndpoint;
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(field);
      if (copied) toast.success("Sync endpoint copied");
      else toast.error("Could not copy automatically — use the endpoint shown above");
    }
  };

  const copyCertificateCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Certificate code copied");
    } catch {
      const field = document.createElement("textarea");
      field.value = code;
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(field);
      if (copied) toast.success("Certificate code copied");
      else toast.error("Could not copy automatically — select the code above");
    }
  };

  const setDraft = (userId: string, patch: Partial<ZoneDraft>) => {
    setZoneDrafts((previous) => ({
      ...previous,
      [userId]: { ...(previous[userId] ?? { gate_id: "", zone: "" }), ...patch },
    }));
  };

  return (
    <div className="space-y-6">
      {/* 1. Gates & zones */}
      <Card>
        <SectionTitle
          icon={DoorOpen}
          title="Gates & Zones"
          description="Configure entry gates, track scan counts and watch capacity before the venue fills up."
        />
        <div className="overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Gate</th>
                <th className="px-3 py-2">Zone</th>
                <th className="px-3 py-2">Capacity</th>
                <th className="px-3 py-2">Scans</th>
                <th className="px-3 py-2">Occupancy</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Notes</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {gatesLoading ? (
                <tr><td colSpan={8} className="px-3 py-4 text-center text-slate-400">Loading gates…</td></tr>
              ) : gates.length === 0 ? (
                <tr><td colSpan={8} className="px-3 py-4 text-center text-slate-400">No gates configured yet.</td></tr>
              ) : gates.map((gate) => {
                const occupancy = Math.max(0, Math.min(100, Number(gate.occupancy_percent) || 0));
                const nearCapacity = occupancy >= 90;
                return (
                  <tr key={gate.id} className="border-t border-slate-100 align-top">
                    <td className="break-words px-3 py-2 font-semibold text-slate-800">{gate.name}</td>
                    <td className="break-words px-3 py-2 text-slate-600">{gate.zone || "—"}</td>
                    <td className="break-words px-3 py-2 text-slate-600">{gate.capacity ?? "—"}</td>
                    <td className="break-words px-3 py-2 text-slate-600">{gate.scans ?? 0}</td>
                    <td className="px-3 py-2">
                      <div className="flex min-w-[120px] flex-col gap-1">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${nearCapacity ? "bg-rose-500" : "bg-gold-500"}`}
                            style={{ width: `${occupancy}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-xs font-semibold text-slate-600">{occupancy}%</span>
                          {nearCapacity && (
                            <Badge label="Near capacity" className="bg-rose-100 text-rose-700" />
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <Badge label={gate.is_open ? "Open" : "Closed"} variant={gate.is_open ? "green" : "slate"} />
                    </td>
                    <td className="break-words px-3 py-2 text-slate-600">{gate.notes || "—"}</td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="ghost" onClick={() => openEditGate(gate)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="border-rose-200 text-rose-600 hover:bg-rose-50"
                          disabled={deleteGateMutation.isPending}
                          onClick={() => {
                            if (window.confirm(`Delete gate "${gate.name}"?`)) deleteGateMutation.mutate(gate.id);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleCreateGate} className="mt-5 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
          <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
            <Plus className="h-4 w-4 text-gold-600" /> Add a gate
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              label="Name"
              placeholder="Main gate"
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
            />
            <Input
              label="Zone"
              placeholder="VIP area"
              value={createForm.zone}
              onChange={(e) => setCreateForm({ ...createForm, zone: e.target.value })}
            />
            <Input
              label="Capacity"
              type="number"
              min={0}
              placeholder="500"
              value={createForm.capacity}
              onChange={(e) => setCreateForm({ ...createForm, capacity: e.target.value })}
            />
            <Select
              label="Status"
              value={createForm.is_open ? "open" : "closed"}
              onChange={(e) => setCreateForm({ ...createForm, is_open: e.target.value === "open" })}
            >
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </Select>
            <div className="flex items-end">
              <Button type="submit" size="md" isLoading={createGateMutation.isPending} className="w-full">
                <Plus className="h-4 w-4" /> Add gate
              </Button>
            </div>
          </div>
          <div className="mt-3">
            <Textarea
              label="Notes"
              rows={2}
              placeholder="Optional instructions for scanners"
              value={createForm.notes}
              onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })}
            />
          </div>
        </form>
      </Card>

      {/* 2. Edge hub */}
      <Card>
        <SectionTitle
          icon={Radio}
          title="Edge Hub"
          description="Offline scanners replay scans through the sync endpoint; scans are idempotent by client id, so retries never double-count attendance."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-navy-100 bg-navy-50/60 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Used tickets</p>
            <p className="mt-1 break-words text-3xl font-extrabold text-navy-900">
              {usedTicketsLoading ? "…" : usedTickets.length}
            </p>
            <p className="mt-1 break-words text-xs text-slate-500">
              Short links already scanned at this event. The edge hub can reject them locally before forwarding.
            </p>
          </div>
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-4">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Sync endpoint</p>
              <code className="mt-1 block break-all rounded bg-slate-50 px-2 py-1.5 text-xs text-slate-700">{syncEndpoint}</code>
            </div>
            <Button variant="outline" size="sm" onClick={copySyncEndpoint} className="self-start">
              <Copy className="h-4 w-4" /> Copy sync endpoint
            </Button>
          </div>
        </div>
      </Card>

      {/* 3. Registrations */}
      <Card>
        <SectionTitle
          icon={ClipboardCheck}
          title="Registrations"
          description="Review incoming registrations. Approving a registration automatically creates a badge."
        />
        <div className="overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Reference</th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Organization</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {registrationsLoading ? (
                <tr><td colSpan={8} className="px-3 py-4 text-center text-slate-400">Loading registrations…</td></tr>
              ) : registrations.length === 0 ? (
                <tr><td colSpan={8} className="px-3 py-4 text-center text-slate-400">No registrations yet.</td></tr>
              ) : registrations.map((registration) => (
                <tr key={registration.id} className="border-t border-slate-100 align-top">
                  <td className="break-words px-3 py-2 font-semibold text-slate-800">{registration.reference}</td>
                  <td className="break-words px-3 py-2 text-slate-700">{registration.full_name}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{registration.email || "—"}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{registration.phone || "—"}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{registration.organization || "—"}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{registration.role || "—"}</td>
                  <td className="px-3 py-2">
                    <Badge
                      label={registration.status || "pending"}
                      variant={registration.status === "approved" ? "green" : registration.status === "rejected" ? "rose" : "pending"}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={registration.status === "approved" || reviewMutation.isPending}
                        onClick={() => reviewMutation.mutate({ registrationId: registration.id, status: "approved" })}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="border-rose-200 text-rose-600 hover:bg-rose-50"
                        disabled={registration.status === "rejected" || reviewMutation.isPending}
                        onClick={() => reviewMutation.mutate({ registrationId: registration.id, status: "rejected" })}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" /> Reject
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 4. Badges */}
      <Card>
        <SectionTitle
          icon={BadgeCheck}
          title="Badges"
          description="Badges created for approved registrations and their print status."
        />
        <div className="overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Badge number</th>
                <th className="px-3 py-2">Holder</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Zone</th>
                <th className="px-3 py-2">Printed</th>
              </tr>
            </thead>
            <tbody>
              {badgesLoading ? (
                <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-400">Loading badges…</td></tr>
              ) : badges.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-400">No badges issued yet.</td></tr>
              ) : badges.map((badge) => (
                <tr key={badge.id} className="border-t border-slate-100 align-top">
                  <td className="break-words px-3 py-2 font-semibold text-slate-800">{badge.badge_number}</td>
                  <td className="break-words px-3 py-2 text-slate-700">{badge.holder_name}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{badge.category || "—"}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{badge.zone || "—"}</td>
                  <td className="px-3 py-2">
                    <Badge label={badge.printed_at ? "Printed" : "Not printed"} variant={badge.printed_at ? "green" : "pending"} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 5. Staff zone assignment */}
      <Card>
        <SectionTitle
          icon={Users}
          title="Staff Zone Assignment"
          description="Assign each staff member to a gate and/or zone for this event."
        />
        {staffLoading ? (
          <p className="text-sm text-slate-500">Loading staff…</p>
        ) : staff.length === 0 ? (
          <p className="text-sm text-slate-500">No staff assigned to this event yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {staff.map((member) => {
              const draft = zoneDrafts[member.user_id] ?? { gate_id: "", zone: "" };
              const savingThisRow = staffZoneMutation.isPending && staffZoneMutation.variables?.userId === member.user_id;
              return (
                <div key={member.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-slate-800">
                        {member.user_full_name || member.user_email || "Staff member"}
                      </p>
                      <p className="break-words text-xs text-slate-500">
                        {member.user_email || "—"} · {member.user_role || "—"}
                      </p>
                    </div>
                    <Badge label={member.user_role || "staff"} variant="slate" />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                    <Select
                      label="Gate"
                      value={draft.gate_id}
                      onChange={(e) => setDraft(member.user_id, { gate_id: e.target.value })}
                    >
                      <option value="">No gate assigned</option>
                      {gates.map((gate) => (
                        <option key={gate.id} value={gate.id}>{gate.name}</option>
                      ))}
                    </Select>
                    <Input
                      label="Zone"
                      placeholder="e.g. VIP entrance"
                      value={draft.zone}
                      onChange={(e) => setDraft(member.user_id, { zone: e.target.value })}
                    />
                    <div>
                      <Button
                        size="md"
                        isLoading={savingThisRow}
                        onClick={() => staffZoneMutation.mutate({
                          userId: member.user_id,
                          payload: { gate_id: draft.gate_id || null, zone: draft.zone.trim() || null },
                        })}
                        className="w-full sm:w-auto"
                      >
                        <MapPin className="h-4 w-4" /> Save
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 6. Certificates */}
      <Card>
        <SectionTitle
          icon={Award}
          title="Certificates"
          description="Issue verifiable certificates and revoke them when needed. Anyone can check a code on the public verification page."
        />
        <div className="overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">Recipient</th>
                <th className="px-3 py-2">Program</th>
                <th className="px-3 py-2">Issued</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {certificatesLoading ? (
                <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">Loading certificates…</td></tr>
              ) : certificates.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">No certificates issued yet.</td></tr>
              ) : certificates.map((certificate) => (
                <tr key={certificate.id} className="border-t border-slate-100 align-top">
                  <td className="break-words px-3 py-2 font-mono font-semibold text-slate-800">
                    <Link
                      href={`/certificate/${encodeURIComponent(certificate.certificate_code)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline decoration-gold-400 underline-offset-2 hover:text-gold-700"
                    >
                      {certificate.certificate_code}
                    </Link>
                  </td>
                  <td className="break-words px-3 py-2 text-slate-700">{certificate.recipient_name}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{certificate.program || "—"}</td>
                  <td className="break-words px-3 py-2 text-slate-600">{formatDate(certificate.issued_at)}</td>
                  <td className="px-3 py-2">
                    <Badge
                      label={certificate.status || "valid"}
                      variant={certificate.status?.toLowerCase() === "valid" ? "green" : "rose"}
                    />
                  </td>
                  <td className="px-3 py-2">
                    {certificate.status?.toLowerCase() === "valid" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="border-rose-200 text-rose-600 hover:bg-rose-50"
                        disabled={revokeCertificateMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`Revoke certificate ${certificate.certificate_code}?`)) {
                            revokeCertificateMutation.mutate(certificate.id);
                          }
                        }}
                      >
                        <Ban className="h-3.5 w-3.5" /> Revoke
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleIssueCertificate} className="mt-5 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
          <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700">
            <Plus className="h-4 w-4 text-gold-600" /> Issue certificate
          </h4>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
            <Input
              label="Recipient name"
              placeholder="Jane Doe"
              value={certificateForm.recipient_name}
              onChange={(e) => setCertificateForm({ ...certificateForm, recipient_name: e.target.value })}
            />
            <Input
              label="Program"
              placeholder="Executive training"
              value={certificateForm.program}
              onChange={(e) => setCertificateForm({ ...certificateForm, program: e.target.value })}
            />
            <Button type="submit" size="md" isLoading={createCertificateMutation.isPending} className="w-full">
              <Award className="h-4 w-4" /> Issue certificate
            </Button>
          </div>
          {issuedCode && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-xs font-semibold text-emerald-800">Certificate issued</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="min-w-0 break-all rounded bg-white px-2 py-1.5 font-mono text-xs text-navy-900">{issuedCode}</code>
                <Button size="sm" variant="ghost" onClick={() => copyCertificateCode(issuedCode)}>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </Button>
                <Link
                  href={`/certificate/${encodeURIComponent(issuedCode)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gold-400 px-3 py-1.5 text-xs font-semibold text-gold-700 hover:bg-gold-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> View verification page
                </Link>
              </div>
            </div>
          )}
        </form>
      </Card>

      {/* Gate edit modal */}
      <Modal
        isOpen={!!editingGate}
        onClose={() => setEditingGate(null)}
        title={`Edit gate: ${editingGate?.name ?? ""}`}
      >
        <form onSubmit={handleUpdateGate} className="space-y-4">
          <Input
            label="Name"
            value={editForm.name}
            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Zone"
              value={editForm.zone}
              onChange={(e) => setEditForm({ ...editForm, zone: e.target.value })}
            />
            <Input
              label="Capacity"
              type="number"
              min={0}
              value={editForm.capacity}
              onChange={(e) => setEditForm({ ...editForm, capacity: e.target.value })}
            />
          </div>
          <Select
            label="Status"
            value={editForm.is_open ? "open" : "closed"}
            onChange={(e) => setEditForm({ ...editForm, is_open: e.target.value === "open" })}
          >
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </Select>
          <Textarea
            label="Notes"
            rows={3}
            value={editForm.notes}
            onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditingGate(null)}>Cancel</Button>
            <Button type="submit" isLoading={updateGateMutation.isPending}>Save changes</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
