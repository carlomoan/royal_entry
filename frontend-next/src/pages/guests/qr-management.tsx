"use client";
import { useState } from "react";
import { useRouter } from "next/router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { QrCode, Copy, RefreshCw, Mail } from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { Card, Badge, Button, Modal, Select } from "@/components/ui";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";

export default function GuestQRManagementPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [selectedGuests, setSelectedGuests] = useState<Set<string>>(new Set());
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendChannel, setSendChannel] = useState("whatsapp");

  // ✅ NEW: Event Selector State
  const [selectedEventId, setSelectedEventId] = useState<string>("");

  // Fetch all events for the dropdown
  const { data: events = [] } = useQuery({
    queryKey: ["events-qr-management"],
    queryFn: async () => (await api.get("/events?per_page=100")).data.data,
  });

  // Fetch guests and invitations for the SELECTED event
  const { data: guests = [], isLoading } = useQuery({
    queryKey: ["guests-qr", selectedEventId],
    queryFn: async () => (await api.get(`/events/${selectedEventId}/guests?per_page=100`)).data.data,
    enabled: !!selectedEventId,
  });

  const { data: invitations = [] } = useQuery({
    queryKey: ["invitations-qr", selectedEventId],
    queryFn: async () => (await api.get(`/events/${selectedEventId}/invitations`)).data.data,
    enabled: !!selectedEventId,
  });

  const regenerateMutation = useMutation({
    mutationFn: (guestIds: string[]) => api.post(`/events/${selectedEventId}/invitations/generate`, { guest_ids: guestIds, overwrite: true }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["invitations-qr", selectedEventId] }); setRegenerateOpen(false); toast.success("Links regenerated"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed"),
  });

  const sendInvitationMutation = useMutation({
    mutationFn: (payload: { guest_ids: string[]; channel: string }) => api.post(`/events/${selectedEventId}/invitations/send`, payload),
    onSuccess: (r: any) => { qc.invalidateQueries({ queryKey: ["invitations-qr", selectedEventId] }); setSendOpen(false); toast.success(`Sent to ${r.data.data?.sent ?? 0} guests`); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed"),
  });

  const guestRows = guests.map((guest: any) => {
    const invitation = invitations.find((inv: any) => inv.guest_id === guest.id);
    return {
      ...guest,
      short_link: invitation?.short_link || "Not generated",
      invitation_status: invitation?.status || "pending",
    };
  });

  const columns: ColumnDef<any>[] = [
    { key: "full_name", label: "Guest", sortable: true, render: (g) => <span className="font-medium text-slate-900">{g.full_name}</span> },
    { key: "phone", label: "Phone", sortable: true, render: (g) => <span className="text-slate-500">{g.phone}</span> },
    { key: "guest_category", label: "Category", sortable: true, render: (g) => <Badge label={g.guest_category || "Regular"} variant="blue" /> },
    { key: "short_link", label: "Invitation Link", render: (g) => <code className="text-xs bg-slate-100 px-2 py-1 rounded">{g.short_link}</code> },
    { key: "invitation_status", label: "Status", sortable: true, render: (g) => <Badge label={g.invitation_status} /> },
    {
      key: "actions", label: "Actions",
      render: (g) => (
        <div className="flex gap-1">
          <button
            onClick={() => copyLink(g.short_link === "Not generated" ? "" : `${window.location.origin}/g/${g.short_link}`)}
            className="rounded p-1 text-slate-500 hover:bg-slate-100"
            title="Copy link"
          >
            <Copy className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  const bulkActions = [
    {
      key: "regenerate",
      label: "Regenerate Links",
      icon: <RefreshCw className="h-3.5 w-3.5" />,
      onClick: (ids: string[]) => { setSelectedGuests(new Set(ids)); setRegenerateOpen(true); },
    },
    {
      key: "send",
      label: "Send Invitations",
      icon: <Mail className="h-3.5 w-3.5" />,
      onClick: (ids: string[]) => { setSelectedGuests(new Set(ids)); setSendOpen(true); },
    },
  ];

  const statusFilter = {
    key: "invitation_status",
    label: "Status",
    options: ["pending", "sent", "viewed", "scanned", "expired"].map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1) })),
  };

  const copyLink = (link: string) => {
    navigator.clipboard.writeText(link);
    toast.success("Link copied");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Guest QR/Link Management</h1>
          <p className="text-sm text-slate-500">Manage invitation links and QR codes for your guests</p>
        </div>
      </div>

      {/* ✅ Event Selector Dropdown */}
      <Card>
        <div className="flex items-center gap-4">
          <QrCode className="h-8 w-8 text-gold-600" />
          <div className="flex-1">
            <label className="block text-xs font-semibold text-slate-500 mb-1">Select Event to Manage</label>
            <Select value={selectedEventId} onChange={(e) => { setSelectedEventId(e.target.value); setSelectedGuests(new Set()); }}>
              <option value="">— Choose an event —</option>
              {events.map((event: any) => (
                <option key={event.id} value={event.id}>{event.title}</option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {selectedEventId && (
        <>
          {/* Guests Table — DataTable provides selection, bulk actions, search and pagination */}
          <Card>
            {isLoading ? (
              <p className="py-6 text-sm text-slate-500">Loading guests...</p>
            ) : (
              <DataTable
                key={selectedEventId}
                data={guestRows}
                columns={columns}
                showCheckboxes
                bulkActions={bulkActions}
                searchPlaceholder="Search guests by name, phone or category..."
                searchFields={["full_name", "phone", "guest_category", "short_link"]}
                filters={[statusFilter]}
                pageSize={20}
                emptyMessage="No guests for this event"
              />
            )}
          </Card>
        </>
      )}

      {/* Regenerate Modal */}
      <Modal isOpen={regenerateOpen} onClose={() => setRegenerateOpen(false)} title="Regenerate Invitation Links" size="md">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Regenerate links for {selectedGuests.size} selected guest(s)?</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRegenerateOpen(false)}>Cancel</Button>
            <Button onClick={() => regenerateMutation.mutate(Array.from(selectedGuests))} isLoading={regenerateMutation.isPending}>
              <RefreshCw className="h-4 w-4" /> Regenerate
            </Button>
          </div>
        </div>
      </Modal>

      {/* Send Invitations Modal */}
      <Modal isOpen={sendOpen} onClose={() => setSendOpen(false)} title="Send Invitations" size="md">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Send invitations to {selectedGuests.size} selected guest(s) via:</p>
          <Select value={sendChannel} onChange={(e) => setSendChannel(e.target.value)}>
            <option value="whatsapp">WhatsApp</option>
            <option value="sms">SMS</option>
            <option value="email">Email</option>
            <option value="telegram">Telegram</option>
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSendOpen(false)}>Cancel</Button>
            <Button onClick={() => sendInvitationMutation.mutate({ guest_ids: Array.from(selectedGuests), channel: sendChannel })} isLoading={sendInvitationMutation.isPending}>
              <Mail className="h-4 w-4" /> Send Invitations
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
