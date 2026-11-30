"use client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import {
  ArrowLeft, ArrowUpRight, Banknote, Radio, ScanLine, Users, Zap, QrCode, FileText, Mail,
  UserPlus, Upload, Download, FileUp, Plus, Trash2, CheckSquare, Square, MoreVertical,
  MessageSquare, MessageCircle, Smartphone, Copy, ExternalLink, AlertCircle, Send, Bell, CheckCircle, Pencil,
  Palette, LayoutDashboard, RefreshCw, Power, PowerOff, Info, ClipboardCheck, Ticket, DoorOpen, Bus
} from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { Card, Badge, Button, StatCard, Modal, Input, Select, Textarea } from "@/components/ui";
import ArrivalMessagesEditor from "@/components/events/ArrivalMessagesEditor";
import EventSettingsEditor from "@/components/events/EventSettingsEditor";
import EventDetailsForm from "@/components/events/EventDetailsForm";
import CorporateTab from "@/components/events/CorporateTab";
import MessagesTab from "@/components/events/MessagesTab";
import AttendanceReconciliation from "@/components/events/AttendanceReconciliation";
import GatesZonesTab from "@/components/events/GatesZonesTab";
import ViewerTransportTab from "@/components/events/ViewerTransportTab";
import { DataTable, type ColumnDef } from "@/components/ui/DataTable";
import { formatDate, formatTZS } from "@/lib/utils";
import { cn } from "@/lib/utils";
import CollapsibleSection from "@/components/ui/CollapsibleSection";

const ROLE_LABELS: Record<string, string> = {
  superadmin: "Super Admin", platform_admin: "Platform Admin", system_admin: "System Admin",
  account_admin: "Account Admin", event_manager: "Event Manager", event_accountant: "Event Accountant",
  secretary: "Secretary", scanner_attendant: "Scanner Attendant", viewer: "Viewer",
};

export default function EventDetailPage() {
  const router = useRouter();
  const id = router.query.id as string;
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState("overview");
  const [navCollapsed, setNavCollapsed] = useState(true);

  const { data: summary, isLoading } = useQuery({
    queryKey: ["event-summary", id],
    queryFn: async () => (await api.get(`/events/${id}/summary`)).data.data,
    enabled: !!id && id !== "undefined",
  });

  const { data: cardTemplates = [] } = useQuery({
    queryKey: ["card-templates"],
    queryFn: async () => (await api.get("/cards/templates")).data.data ?? [],
    enabled: !!id && id !== "undefined",
  });

  // Card design assignment for this event (invitation + check-in templates)
  const [selectedCardTemplateId, setSelectedCardTemplateId] = useState("");
  const [selectedCheckinTemplateId, setSelectedCheckinTemplateId] = useState("");
  useEffect(() => {
    if (summary?.event?.card_template_id) {
      setSelectedCardTemplateId(summary.event.card_template_id);
    }
    if (summary?.event?.checkin_card_template_id) {
      setSelectedCheckinTemplateId(summary.event.checkin_card_template_id);
    }
  }, [summary?.event?.card_template_id, summary?.event?.checkin_card_template_id]);

  const assignCardMutation = useMutation({
    mutationFn: (payload: { card_template_id?: string; checkin_card_template_id?: string }) =>
      api.put(`/events/${id}`, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["event-summary", id] });
      toast.success("Card designs updated for this event");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed to update card designs"),
  });

  const genMutation = useMutation({
    // Empty object body so axios sends Content-Type: application/json.
    mutationFn: () => api.post(`/events/${id}/invitations/generate`, {}),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event-summary", id] }); toast.success("Invitation links generated"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });

  const sendInvitationsMutation = useMutation({
    mutationFn: (payload: { guest_ids?: string[]; channel?: string }) =>
      api.post(`/events/${id}/invitations/send`, payload),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["event-summary", id] });
      toast.success(`Invitations sent to ${r.data.data.sent} guests`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed"),
  });

  const saveTheDateMutation = useMutation({
    mutationFn: () => api.post(`/events/${id}/send-save-the-date`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event-summary", id] }); toast.success("Save-the-date sent!"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });

  const submitMutation = useMutation({
    mutationFn: () => api.post(`/events/${id}/submit`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event-summary", id] }); toast.success("Event submitted for approval"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });

  const completeMutation = useMutation({
    mutationFn: () => api.post(`/events/${id}/complete`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event-summary", id] }); toast.success("Event completed & thank-yous sent"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });

  const deactivateMutation = useMutation({
    mutationFn: () => api.post(`/events/${id}/deactivate`),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["event-summary", id] });
      toast.success(r?.data?.message ?? "Event deactivated");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.response?.data?.message ?? e?.message ?? "Failed to deactivate event"),
  });

  const activateMutation = useMutation({
    // Empty object body so axios sends Content-Type: application/json.
    mutationFn: () => api.post(`/events/${id}/activate`, {}),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event-summary", id] }); toast.success("Event activated"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.response?.data?.message ?? e?.message ?? "Failed to activate event"),
  });

  const downloadReport = () => {
    api.get(`/events/${id}/report/pdf`, { responseType: "blob" }).then((r: any) => {
      const url = window.URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `event-report-${id}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success("Report downloaded");
    }).catch(() => toast.error("Failed to download report"));
  };
  if (!id || id === "undefined" || isLoading) return <p className="text-sm text-slate-500">Loading event details…</p>;
  if (!summary) return <p className="text-sm text-rose-700">Event details could not be loaded.</p>;

  const { event, summary: stats } = summary;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl bg-navy-950 p-6 text-white shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="flex items-start gap-4">
            <button onClick={() => router.back()} className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10 transition hover:bg-white/20">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold">{event.title}</h1>
                <Badge label={event.status} className="bg-white/15 text-white" />
              </div>
              <p className="mt-1 text-sm text-slate-400">
                {event.venue_name || "Venue not set"} · {formatDate(event.event_date)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => genMutation.mutate()} isLoading={genMutation.isPending} variant="outline" size="sm">
              <QrCode className="h-4 w-4" /> Generate links
            </Button>
            <Button onClick={() => sendInvitationsMutation.mutate({})} isLoading={sendInvitationsMutation.isPending} variant="outline" size="sm">
              <Mail className="h-4 w-4" /> Send Invitations
            </Button>
            <Button onClick={downloadReport} variant="outline" size="sm">
              <FileText className="h-4 w-4" /> Report (PDF)
            </Button>
            {event.status === "draft" && (
              <Button onClick={() => submitMutation.mutate()} isLoading={submitMutation.isPending} variant="outline" size="sm">
                <ArrowUpRight className="h-4 w-4" /> Submit for approval
              </Button>
            )}
            {(event.status === "draft" || event.status === "approved") && !event.save_the_date_sent_at && (
              <Button onClick={() => saveTheDateMutation.mutate()} isLoading={saveTheDateMutation.isPending} variant="outline" size="sm">
                <Mail className="h-4 w-4" /> Save the Date
              </Button>
            )}
            {event.status !== "active" && event.status !== "completed" && (
              <Button onClick={() => activateMutation.mutate()} isLoading={activateMutation.isPending} variant="outline" size="sm">
                <Power className="h-4 w-4" /> Activate
              </Button>
            )}
            {event.status === "active" && (
              <>
                <Button
                  onClick={() => deactivateMutation.mutate()}
                  isLoading={deactivateMutation.isPending}
                  variant="outline"
                  size="sm"
                  className="border-amber-400 text-amber-700 hover:bg-amber-50 focus:ring-amber-100"
                >
                  <PowerOff className="h-4 w-4" /> Deactivate
                </Button>
                <Button onClick={() => completeMutation.mutate()} isLoading={completeMutation.isPending} variant="primary" size="sm">
                  Complete Event
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Stats */}
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3">
          <MiniStat label="Guests" value={stats.total_guests} />
          <MiniStat label="Arrived" value={stats.guests_arrived} />
          <MiniStat label="Confirmed" value={stats.rsvp_confirmed} />
          <MiniStat label="Declined" value={stats.rsvp_declined} />
          <MiniStat label="Invites sent" value={stats.invitations_sent} />
          <MiniStat label="Michango" value={`TZS ${(stats.michango_collected_tsh / 1000).toFixed(0)}k`} />
        </div>
      </div>

      {/* Zenith-style workspace: grouped vertical nav + content */}
      <div className={cn("grid gap-6", navCollapsed ? "lg:grid-cols-[64px_minmax(0,1fr)]" : "lg:grid-cols-[236px_minmax(0,1fr)]")}>
        <aside className="h-fit rounded-xl border border-slate-200 bg-white p-2 shadow-sm lg:sticky lg:top-4">
          <div className="mb-2 flex items-center justify-between gap-1 px-1">
            {!navCollapsed && <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Event workspace</p>}
            <button
              type="button"
              onClick={() => setNavCollapsed((v) => !v)}
              title={navCollapsed ? "Expand navigation" : "Collapse navigation"}
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-navy-950"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </div>
          {[
            {
              title: "Overview",
              items: [
                { key: "overview", label: "Overview", icon: Zap },
              ],
            },
            {
              title: "People & access",
              items: [
                { key: "guests", label: "Guests", icon: Users },
                { key: "attendance", label: "Attendance", icon: ClipboardCheck },
                { key: "staff", label: "Staff", icon: Users },
              ],
            },
            {
              title: "Money & tickets",
              items: [
                { key: "michango", label: "Michango", icon: Banknote },
                { key: "tickets", label: "Tickets", icon: Ticket },
                ...(event?.event_mode === "corporate" ? [{ key: "corporate", label: "Packages & Bookings", icon: LayoutDashboard }] : []),
              ],
            },
            {
              title: "Gate operations",
              items: [
                { key: "gates-zones", label: "Gates & Zones", icon: DoorOpen },
                { key: "viewer-transport", label: "Viewer & Transport", icon: Bus },
              ],
            },
            {
              title: "Communication",
              items: [
                { key: "messages", label: "Messages", icon: MessageSquare },
                { key: "broadcast", label: "Broadcast", icon: Radio },
              ],
            },
          ].map((group) => (
            <div key={group.title} className="mb-4">
              {!navCollapsed && <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{group.title}</p>}
              <nav className="space-y-0.5">
                {group.items.map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    onClick={() => setActiveTab(key)}
                    title={navCollapsed ? label : undefined}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm transition ${activeTab === key ? "bg-navy-950 font-semibold text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-navy-950"} ${navCollapsed ? "justify-center" : ""}`}
                  >
                    <Icon className="h-4 w-4 flex-shrink-0" /> {!navCollapsed && <span className="truncate">{label}</span>}
                  </button>
                ))}
              </nav>
            </div>
          ))}
          <div className="mt-2 border-t border-slate-100 pt-3">
            {!navCollapsed && <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Quick actions</p>}
            <nav className="space-y-0.5">
              {[
                { label: "WhatsApp preview", icon: MessageCircle, href: `/events/${id}/whatsapp-preview` },
                { label: "Gate dashboard", icon: LayoutDashboard, href: `/events/${id}/gate-dashboard` },
                { label: "Scanner", icon: ScanLine, href: `/events/${id}/scanner` },
                { label: "Scanner kiosk", icon: QrCode, href: `/events/${id}/kiosk` },
              ].map(({ label, icon: Icon, href }) => (
                <button
                  key={label}
                  onClick={() => router.push(href)}
                  title={navCollapsed ? label : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm text-gold-700 transition hover:bg-gold-50 ${navCollapsed ? "justify-center" : ""}`}
                >
                  <Icon className="h-4 w-4 flex-shrink-0" /> {!navCollapsed && <span className="truncate">{label}</span>}
                </button>
              ))}
            </nav>
          </div>
        </aside>

        <div className="min-w-0 space-y-6">

      {/* Content */}
      {activeTab === "overview" && (
        <>
          {event.status === "active" && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
              <p>This event is live. To change its details, deactivate it first, edit, then activate it again.</p>
            </div>
          )}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Event Details">
            <div className="space-y-3">
              {[
                { label: "Title", value: event.title },
                { label: "Date", value: formatDate(event.event_date) },
                { label: "Time", value: event.event_time ?? "—" },
                { label: "Venue", value: event.venue_name ?? "—" },
                { label: "Address", value: event.venue_address ?? "—" },
                { label: "Dress code", value: event.dress_code ?? "—" },
                { label: "Card theme", value: event.card_theme ?? "—" },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-start justify-between gap-6 rounded-lg bg-slate-50 p-4 text-sm">
                  <span className="font-medium text-slate-500">{label}</span>
                  <span className="max-w-[60%] text-right font-semibold text-slate-900">{value}</span>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Attendance Summary">
            <div className="space-y-3">
              {[
                { label: "Total guests", value: stats.total_guests, color: "bg-sky-500" },
                { label: "Arrived", value: stats.guests_arrived, color: "bg-emerald-500" },
                { label: "RSVP confirmed", value: stats.rsvp_confirmed, color: "bg-gold-500" },
                { label: "RSVP declined", value: stats.rsvp_declined, color: "bg-rose-400" },
                { label: "Invites sent", value: stats.invitations_sent, color: "bg-violet-500" },
              ].map(({ label, value, color }) => (
                <div key={label} className="flex items-center gap-3 rounded-lg bg-slate-50 p-4">
                  <div className={`h-3 w-3 rounded-full ${color}`} />
                  <span className="flex-1 text-sm text-slate-600">{label}</span>
                  <span className="text-lg font-black text-slate-900">{value}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>

          <CollapsibleSection title="Complete event details" subtitle="Fill in missing information used on cards and invitations" icon={<Pencil className="h-4 w-4" />}>
            <EventDetailsForm eventId={id} />
          </CollapsibleSection>

          <CollapsibleSection title="Card designs" subtitle="Invitation and check-in templates for this event" icon={<Palette className="h-4 w-4" />}>
          <Card title="Card Designs">
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Invitation template */}
                <div className="rounded-lg border border-slate-200 p-4">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Invitation card</p>
                  <Select
                    label="Template"
                    value={selectedCardTemplateId}
                    onChange={(e) => setSelectedCardTemplateId(e.target.value)}
                  >
                    <option value="">Keep current{event.card_template_id ? "" : " (none set)"}</option>
                    {(cardTemplates as any[])
                      .filter((t) => t.is_active && (t.theme_config?.front_file_id || t.background_file_id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}{t.is_owned === false ? " (Shared)" : ""}
                        </option>
                      ))}
                  </Select>
                  <Button
                    className="mt-3 w-full"
                    size="sm"
                    onClick={() => assignCardMutation.mutate({ card_template_id: selectedCardTemplateId })}
                    isLoading={assignCardMutation.isPending}
                    disabled={!selectedCardTemplateId || selectedCardTemplateId === event.card_template_id}
                  >
                    <Palette className="h-4 w-4" /> Save invitation
                  </Button>
                </div>

                {/* Check-in template */}
                <div className="rounded-lg border border-slate-200 p-4">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Check-in card / ticket</p>
                  <Select
                    label="Template"
                    value={selectedCheckinTemplateId}
                    onChange={(e) => setSelectedCheckinTemplateId(e.target.value)}
                  >
                    <option value="">Keep current{event.checkin_card_template_id ? "" : " (none set)"}</option>
                    {(cardTemplates as any[])
                      .filter((t) => t.is_active && (t.theme_config?.front_file_id || t.background_file_id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}{t.is_owned === false ? " (Shared)" : ""}
                        </option>
                      ))}
                  </Select>
                  <Button
                    className="mt-3 w-full"
                    size="sm"
                    onClick={() => assignCardMutation.mutate({ checkin_card_template_id: selectedCheckinTemplateId })}
                    isLoading={assignCardMutation.isPending}
                    disabled={!selectedCheckinTemplateId || selectedCheckinTemplateId === event.checkin_card_template_id}
                  >
                    <Palette className="h-4 w-4" /> Save check-in
                  </Button>
                </div>
              </div>
              {event.status === "active" || event.status === "completed" ? (
                <p className="text-xs text-amber-600">
                  Deactivate this event to change card designs, then activate it again.
                </p>
              ) : (
                <p className="text-xs text-slate-400">
                  The invitation template is used for guest invitations; the check-in template is used for the check-in card/ticket.
                </p>
              )}
            </div>
          </Card>
          </CollapsibleSection>

          <CollapsibleSection title="Arrival messages" subtitle="Messages shown to guests after they arrive" icon={<Bell className="h-4 w-4" />}>
            <ArrivalMessagesEditor eventId={id} />
          </CollapsibleSection>

          <CollapsibleSection title="Event settings & pass security" subtitle="Mode, card policy, OTP, pledges and parking" icon={<Zap className="h-4 w-4" />}>
            <EventSettingsEditor eventId={id} />
          </CollapsibleSection>
        </>
      )}

      {activeTab === "guests" && <GuestsTab eventId={id} />}
      {activeTab === "tickets" && <TicketsTab eventId={id} />}
      {activeTab === "staff" && <EventStaffTab eventId={id} />}
      {activeTab === "broadcast" && <BroadcastTab eventId={id} />}
      {activeTab === "michango" && <MichangoTab eventId={id} />}
      {activeTab === "messages" && <MessagesTab eventId={id} isDemo={!!event.is_demo} />}
      {activeTab === "corporate" && <CorporateTab eventId={id} />}
      {activeTab === "attendance" && <AttendanceReconciliation eventId={id} />}
      {activeTab === "gates-zones" && <GatesZonesTab eventId={id} />}
      {activeTab === "viewer-transport" && <ViewerTransportTab eventId={id} />}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MINI STAT HELPER
// ============================================================================
function MiniStat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/10 p-4 backdrop-blur-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-300">{label}</p>
      <p className="mt-1 text-2xl font-black text-white">{value}</p>
    </div>
  );
}

function formatTsh(amount: number): string {
  return `TZS ${Math.max(0, amount).toLocaleString("en-TZ")}`;
}

// ============================================================================
// BROADCAST TAB
// ============================================================================
interface MessageHistoryItem {
  id: string;
  campaign_id: string | null;
  campaign_name: string | null;
  guest_id: string | null;
  guest_name: string;
  guest_phone: string | null;
  channel: string;
  status: "sent" | "failed";
  provider_message_id: string | null;
  error_message: string | null;
  delivered_at: string;
}

const MESSAGE_CHANNEL_BADGE: Record<string, string> = {
  sms: "bg-sky-100 text-sky-700",
  whatsapp: "bg-emerald-100 text-emerald-700",
  email: "bg-amber-100 text-amber-700",
  telegram: "bg-violet-100 text-violet-700",
};

const BROADCAST_VARIABLES: { label: string; token: string }[] = [
  { label: "Full name", token: "[fullname]" },
  { label: "Check-in token", token: "[checkintoken]" },
  { label: "Check-in link", token: "[checkinlink]" },
  { label: "QR image", token: "[qrurl]" },
  { label: "Phone", token: "[phone]" },
  { label: "Table", token: "[table]" },
  { label: "Class", token: "[category]" },
  { label: "Event", token: "[event]" },
  { label: "Date", token: "[date]" },
  { label: "Venue", token: "[venue]" },
];

const BROADCAST_PREVIEW_VALUES: Record<string, string> = {
  fullname: "Amina Hassan",
  full_name: "Amina Hassan",
  name: "Amina Hassan",
  phone: "255712345678",
  table: "3",
  category: "VIP",
  checkintoken: "LAFE-QORI-2180",
  entry_code: "LAFE-QORI-2180",
  token: "LAFE-QORI-2180",
  checkinlink: "sample-link",
  qrurl: "sample-link",
  event: "Sample Event",
  eventtitle: "Sample Event",
  date: "2026-12-15",
  venue: "Main Hall",
};

function previewBroadcastMessage(text: string) {
  return text.replace(/\[([a-z_]+)\]|\{\{([a-z_]+)\}\}/gi, (match, bracketKey, braceKey) => {
    const key = (bracketKey ?? braceKey).toLowerCase();
    return BROADCAST_PREVIEW_VALUES[key] ?? match;
  });
}

function BroadcastTab({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [recipientType, setRecipientType] = useState("all");
  const [channels, setChannels] = useState<string[]>(["whatsapp"]);
  const [scheduledAt, setScheduledAt] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [cardTemplateId, setCardTemplateId] = useState("");
  const [expandedBroadcast, setExpandedBroadcast] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState("");

  const { data: messageTemplates = [] } = useQuery({
    queryKey: ["message-templates"],
    queryFn: async () => (await api.get("/message-templates")).data.data ?? [],
  });
  const { data: cardTemplates = [] } = useQuery({
    queryKey: ["card-templates"],
    queryFn: async () => (await api.get("/cards/templates")).data.data ?? [],
  });

  const { data: broadcasts, isLoading } = useQuery({
    queryKey: ["broadcasts", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/broadcasts?per_page=20`)).data.data,
  });

  const { data: deliveries = [], isLoading: deliveriesLoading } = useQuery({
    queryKey: ["broadcast-deliveries", eventId, expandedBroadcast],
    queryFn: async () => (await api.get(`/events/${eventId}/broadcasts/${expandedBroadcast}/deliveries`)).data.data,
    enabled: !!expandedBroadcast,
  });

  const { data: messageHistory = [], isLoading: historyLoading } = useQuery({
    queryKey: ["message-history", eventId, channelFilter],
    queryFn: async () => {
      const res = await api.get<{ data: MessageHistoryItem[] }>(
        `/events/${eventId}/message-history?channel=${channelFilter}&limit=200`
      );
      return res.data.data ?? [];
    },
    refetchInterval: 30000,
  });

  const historyStats = {
    total: messageHistory.length,
    sent: messageHistory.filter((m) => m.status === "sent").length,
    failed: messageHistory.filter((m) => m.status === "failed").length,
    channels: new Set(messageHistory.map((m) => m.channel).filter(Boolean)).size,
  };

  const historyColumns: ColumnDef<MessageHistoryItem>[] = [
    {
      key: "delivered_at",
      label: "Time",
      sortable: true,
      render: (m) => (
        <span className="block break-words text-slate-600">
          {formatDate(m.delivered_at)}{" "}
          <span className="text-slate-400">
            {new Date(m.delivered_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </span>
        </span>
      ),
    },
    { key: "campaign_name", label: "Campaign", render: (m) => <span className="block break-words font-medium text-slate-800">{m.campaign_name ?? "—"}</span> },
    {
      key: "guest_name",
      label: "Guest",
      render: (m) => (
        <span className="block break-words text-slate-700">
          {m.guest_name}
          {m.guest_phone && <span className="block break-words text-xs text-slate-400">{m.guest_phone}</span>}
        </span>
      ),
    },
    { key: "channel", label: "Channel", render: (m) => <Badge label={m.channel} variant="slate" className={MESSAGE_CHANNEL_BADGE[m.channel.toLowerCase()]} /> },
    { key: "status", label: "Status", render: (m) => <Badge label={m.status} variant={m.status === "sent" ? "green" : "rose"} /> },
    { key: "provider_message_id", label: "Provider ID", render: (m) => <span className="block break-words font-mono text-xs text-slate-600">{m.provider_message_id ?? "—"}</span> },
    { key: "error_message", label: "Error", render: (m) => <span className={cn("block break-words text-xs", m.error_message ? "text-rose-600" : "text-slate-400")}>{m.error_message ?? "—"}</span> },
  ];

  const sendMutation = useMutation({
    mutationFn: (payload: any) => Promise.all(payload.channels.map((channel: string) => api.post(`/events/${eventId}/broadcast`, { ...payload, channel }))),
    onSuccess: (responses: any[]) => {
      qc.invalidateQueries({ queryKey: ["broadcasts", eventId] });
      setComposeOpen(false);
      setMessage("");
      setChannels(["whatsapp"]);
      setScheduledAt("");
      const sent = responses.reduce((total, response) => total + (response.data.data?.sent ?? 0), 0);
      toast.success(`Broadcast sent through ${responses.length} channel(s) to ${sent} deliveries`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to send broadcast"),
  });

  const invalidateBroadcastData = () => {
    qc.invalidateQueries({ queryKey: ["broadcasts", eventId] });
    qc.invalidateQueries({ queryKey: ["broadcast-deliveries", eventId] });
    qc.invalidateQueries({ queryKey: ["message-history", eventId] });
  };

  const deleteBroadcastMutation = useMutation({
    mutationFn: (campaignId: string) => api.delete(`/events/${eventId}/broadcasts/${campaignId}`),
    onSuccess: (_response, campaignId) => {
      invalidateBroadcastData();
      if (expandedBroadcast === campaignId) setExpandedBroadcast(null);
      toast.success("Broadcast and its deliveries deleted");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.response?.data?.message ?? "Failed to delete broadcast"),
  });

  const clearDeliveriesMutation = useMutation({
    mutationFn: (campaignId: string) => api.delete(`/events/${eventId}/broadcasts/${campaignId}/deliveries`),
    onSuccess: (response: any) => {
      invalidateBroadcastData();
      toast.success(`Cleared ${response?.data?.data?.deleted ?? 0} delivery record(s)`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.response?.data?.message ?? "Failed to clear deliveries"),
  });

  const handleSend = () => {
    sendMutation.mutate({
      recipient_type: recipientType,
      channels,
      channel: channels[0],
      target: recipientType,
      message,
      scheduled_at: scheduledAt || undefined,
      card_template_id: cardTemplateId || undefined,
    });
  };

  const toggleChannel = (channel: string) => {
    setChannels((prev) =>
      prev.includes(channel) ? prev.filter((c) => c !== channel) : [...prev, channel]
    );
  };

  const insertVariable = (token: string) => {
    const textarea = messageRef.current;
    const focused = textarea && document.activeElement === textarea;
    const start = focused ? textarea.selectionStart : message.length;
    const end = focused ? textarea.selectionEnd : message.length;
    setMessage(message.slice(0, start) + token + message.slice(end));
    requestAnimationFrame(() => {
      const el = messageRef.current;
      if (!el) return;
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <Card title="Broadcast Messages">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-slate-500">Send messages to guests via SMS, WhatsApp, or Email</p>
        <Button size="sm" onClick={() => setComposeOpen(true)}>
          <Radio className="mr-2 h-4 w-4" /> New Broadcast
        </Button>
      </div>

      {isLoading ? (
        <p className="py-8 text-center text-sm text-slate-500">Loading broadcasts...</p>
      ) : !broadcasts || broadcasts.length === 0 ? (
        <div className="py-12 text-center">
          <Radio className="mx-auto mb-3 h-12 w-12 text-slate-300" />
          <p className="text-sm text-slate-500">No broadcasts sent yet</p>
        </div>
      ) : (
        <div className="space-y-3">
          {broadcasts.map((b: any) => (
            <div key={b.id} className="rounded-lg border border-slate-200 p-4">
              <div className="mb-2 flex items-start justify-between gap-4">
                <div className="flex-1">
                  <p className="font-medium text-slate-900">{b.message}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(b.channels ?? [b.channel]).map((ch: string) => (
                      <Badge key={ch} label={ch} variant="blue" />
                    ))}
                    <Badge label={b.target_audience ?? "all"} variant="slate" />
                  </div>
                </div>
                <div className="text-right">
                  <Badge label={b.status} variant={b.status === "sent" ? "green" : b.status === "failed" ? "rose" : "amber"} />
                  <p className="mt-1 text-xs text-slate-500">{formatDate(b.created_at)}</p>
                </div>
              </div>
              <div className="flex gap-4 text-xs text-slate-600">
                <span>Sent: <strong className="text-emerald-600">{b.successfully_sent ?? 0}</strong></span>
                <span>Failed: <strong className="text-rose-600">{b.failed_count ?? 0}</strong></span>
                <span>Total: <strong className="text-slate-700">{b.total_recipients ?? 0}</strong></span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <button type="button" onClick={() => setExpandedBroadcast(expandedBroadcast === b.id ? null : b.id)} className="text-xs font-semibold text-gold-700 hover:underline">
                  {expandedBroadcast === b.id ? "Hide delivery details" : "Show delivery details"}
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm("Clear all delivery records for this broadcast? The campaign will be kept.")) {
                        clearDeliveriesMutation.mutate(b.id);
                      }
                    }}
                    disabled={clearDeliveriesMutation.isPending}
                    className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                    title="Clear deliveries but keep this campaign"
                  >
                    Clear deliveries
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm("Delete this broadcast and all its delivery records? This cannot be undone.")) {
                        deleteBroadcastMutation.mutate(b.id);
                      }
                    }}
                    disabled={deleteBroadcastMutation.isPending}
                    className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-100 disabled:opacity-50"
                    title="Delete broadcast and all deliveries"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </div>
              {expandedBroadcast === b.id && (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm("Clear all deliveries for this campaign? The campaign will be kept.")) {
                          clearDeliveriesMutation.mutate(b.id);
                        }
                      }}
                      disabled={clearDeliveriesMutation.isPending}
                      className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Clear all deliveries for this campaign
                    </button>
                  </div>
                  {deliveriesLoading ? <p className="text-xs text-slate-400">Loading delivery statuses…</p> : deliveries.length === 0 ? <p className="text-xs text-slate-400">No delivery records.</p> : deliveries.map((delivery: any) => (
                    <div key={delivery.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                      <span className="font-medium text-slate-700">{delivery.guest_name}</span>
                      <Badge label={delivery.channel} variant="blue" />
                      <Badge label={delivery.status} variant={delivery.status === "sent" ? "green" : "rose"} />
                      {delivery.error_message && <span className="text-rose-600">{delivery.error_message}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-6 border-t border-slate-100 pt-6">
        <Card
          title="Message history"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="w-36 py-1.5 text-xs"
                aria-label="Filter message history by channel"
              >
                <option value="">All</option>
                <option value="sms">SMS</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
                <option value="telegram">Telegram</option>
              </Select>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => qc.invalidateQueries({ queryKey: ["message-history", eventId, channelFilter] })}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </Button>
            </div>
          }
        >
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard title="Total messages" value={historyStats.total} icon={MessageSquare} color="blue" />
            <StatCard title="Sent" value={historyStats.sent} icon={CheckCircle} color="green" />
            <StatCard title="Failed" value={historyStats.failed} icon={AlertCircle} color="red" />
            <StatCard title="Channels used" value={historyStats.channels} icon={Radio} color="gold" />
          </div>
          <div className="mt-5">
            {historyLoading ? (
              <p className="py-8 text-center text-sm text-slate-500">Loading message history...</p>
            ) : (
              <DataTable
                data={messageHistory}
                columns={historyColumns}
                pageSize={200}
                showCheckboxes={false}
                showSearch={false}
                showFilters={false}
                sortField="delivered_at"
                sortDir="desc"
                emptyMessage="No messages sent yet. Compose a broadcast above to see its history here."
              />
            )}
          </div>
        </Card>
      </div>

      <Modal isOpen={composeOpen} onClose={() => setComposeOpen(false)} title="Compose Broadcast" size="lg">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">Message template</label>
              <Select value={templateId} onChange={(e) => {
                const id = e.target.value;
                setTemplateId(id);
                const tpl = messageTemplates.find((t: any) => t.id === id);
                if (tpl?.body) setMessage(tpl.body);
              }}>
                <option value="">— Custom message —</option>
                {messageTemplates.map((t: any) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.channel_kind})</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">Card template (optional)</label>
              <Select value={cardTemplateId} onChange={(e) => setCardTemplateId(e.target.value)}>
                <option value="">— No card —</option>
                {cardTemplates
                  .filter((t: any) => t.is_active && (t.theme_config?.front_file_id || t.background_file_id))
                  .map((t: any) => (
                    <option key={t.id} value={t.id}>{t.name}{t.is_owned === false ? " (Shared)" : ""}</option>
                  ))}
              </Select>
            </div>
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Message</label>
            <textarea ref={messageRef} value={message} onChange={(e) => setMessage(e.target.value)} rows={4} placeholder="Type your message here..." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {BROADCAST_VARIABLES.map(({ label, token }) => (
                <button key={token} type="button" title={token} onClick={() => insertVariable(token)} className="rounded-full border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600 transition hover:border-gold-500 hover:bg-gold-50 hover:text-gold-700">
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">Placeholders are replaced per guest before sending. The check-in token is a short code the gate can type quickly.</p>
            <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-700">Preview: </span>
              <span className="whitespace-pre-wrap break-words">{previewBroadcastMessage(message) || "Your message preview will appear here..."}</span>
            </div>
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Recipients</label>
            <Select value={recipientType} onChange={(e) => setRecipientType(e.target.value)}>
              <option value="all">All guests</option>
              <option value="vip">VIP guests only</option>
              <option value="paid">Fully paid pledges</option>
              <option value="partial">Partially paid pledges</option>
              <option value="unpaid">Unpaid pledges</option>
              <option value="special">Special guests / staff</option>
              <option value="unconfirmed">Guests who haven't RSVP'd</option>
              <option value="confirmed">Confirmed attendees</option>
            </Select>
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Channels</label>
            <div className="flex flex-wrap gap-2">
              {["whatsapp", "sms", "email", "telegram"].map((ch) => (
                <button key={ch} type="button" onClick={() => toggleChannel(ch)} className={cn("rounded-lg border px-4 py-2 text-sm font-medium transition", channels.includes(ch) ? "border-gold-500 bg-gold-50 text-gold-700" : "border-slate-300 bg-white text-slate-600 hover:border-slate-400")}>
                  {ch.charAt(0).toUpperCase() + ch.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Schedule (optional)</label>
            <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            <p className="mt-1 text-xs text-slate-500">Leave empty to send immediately</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setComposeOpen(false)}>Cancel</Button>
            <Button onClick={handleSend} isLoading={sendMutation.isPending} disabled={!message.trim() || channels.length === 0}>
              <Send className="mr-2 h-4 w-4" /> Send Broadcast
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

const CARD_BATCH_VARIABLES = [
  "{{guest_name}}",
  "{{event_title}}",
  "{{entry_code}}",
  "{{check_in_link}}",
];

// Check-in card delivery: issues the card when eligible, then tries
// WhatsApp -> Email -> SMS (feature phones receive SMS only).
function useSendCheckinMutations(eventId: string) {
  const qc = useQueryClient();

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["guests-for-pledge", eventId] });
    qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
  };

  const sendCheckinMutation = useMutation({
    mutationFn: (guestId: string) => api.post(`/events/${eventId}/guests/${guestId}/send-checkin`),
    onSuccess: (r: any) => {
      invalidate();
      toast.success(r?.data?.data?.message ?? r?.data?.message ?? "Check-in details sent");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed to send check-in details"),
  });

  const sendCheckinBulkMutation = useMutation({
    mutationFn: (guestIds: string[]) => api.post(`/events/${eventId}/guests/send-checkin`, { guest_ids: guestIds }),
    onSuccess: (r: any) => {
      invalidate();
      const result = r?.data?.data ?? {};
      toast.success(`Check-in details sent to ${result.sent ?? 0} guest(s)${result.failed ? `, ${result.failed} failed` : ""}`);
      if (Array.isArray(result.errors) && result.errors.length > 0) {
        toast.error(<span className="break-words">{result.errors.join("; ")}</span>);
      }
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed to send check-in details"),
  });

  return { sendCheckinMutation, sendCheckinBulkMutation };
}

interface PledgePayment {
  id: string;
  pledge_id: string | null;
  guest_id: string | null;
  guest_name: string | null;
  amount_tsh: number;
  payment_method: string;
  payment_reference: string | null;
  notes: string | null;
  batch_id: string | null;
  recorded_by_name: string | null;
  created_at: string;
}

// ============================================================================
// MICHANGO TAB
// ============================================================================
function MichangoTab({ eventId }: { eventId: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState<string | null>(null);
  const [bulkPayOpen, setBulkPayOpen] = useState(false);
  const [bulkPayMethod, setBulkPayMethod] = useState("manual");
  const [bulkPayReference, setBulkPayReference] = useState("");
  const [bulkPayRows, setBulkPayRows] = useState<Record<string, { checked: boolean; amount: string }>>({});
  const [bulkPayResult, setBulkPayResult] = useState<any | null>(null);
  const [paymentHistorySearch, setPaymentHistorySearch] = useState("");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("");
  const [selectedPledgeGuestIds, setSelectedPledgeGuestIds] = useState<string[]>([]);
  const [pledgeGuestSearch, setPledgeGuestSearch] = useState("");
  const [pledgeAmount, setPledgeAmount] = useState("");
  const [pledgeDueDate, setPledgeDueDate] = useState("");
  const [pledgeNotes, setPledgeNotes] = useState("");
  const [isPledgeExempt, setIsPledgeExempt] = useState(false);
  const [defaultPledgeAmount, setDefaultPledgeAmount] = useState(50000);
  const [cardGuest, setCardGuest] = useState<any | null>(null);
  const [cardQrUrl, setCardQrUrl] = useState<string | null>(null);
  const [issuedCard, setIssuedCard] = useState<any | null>(null);
  const [selectedCardGuestIds, setSelectedCardGuestIds] = useState<string[]>([]);
  const [cardBatchOpen, setCardBatchOpen] = useState(false);
  const [cardBatchChannel, setCardBatchChannel] = useState("auto");
  const [cardBatchMessage, setCardBatchMessage] = useState("");
  const { sendCheckinMutation } = useSendCheckinMutations(eventId);

  const CATEGORY_PLEDGE_DEFAULTS: Record<string, number> = {
    "VVIP": 200000, "VIP": 100000, "Platinum": 250000, "Gold": 150000,
    "Silver": 100000, "Premium": 75000, "Regular": 50000, "Normal": 50000,
    "Family": 0, "Staff": 0, "Service Provider": 0, "Special Guest": 0, "Event Character": 0,
  };

  const { data: response, isLoading } = useQuery({
    queryKey: ["michango", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/michango?per_page=50`)).data,
  });

  const { data: invitations = [] } = useQuery({
    queryKey: ["invitations", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/invitations`)).data.data,
  });

  const { data: summary } = useQuery({
    queryKey: ["michango-summary", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/michango/summary`)).data.data,
  });

  const { data: guestsData } = useQuery({
    queryKey: ["guests-for-pledge", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/guests?per_page=500`)).data.data,
  });

  const { data: payments = [], isLoading: paymentHistoryLoading } = useQuery<PledgePayment[]>({
    queryKey: ["pledge-payments", eventId],
    queryFn: async () => {
      const res = await api.get<{ data: PledgePayment[] }>(`/events/${eventId}/michango/payments`);
      return res.data.data ?? [];
    },
    refetchInterval: 30000,
  });

  const pledges = Array.isArray(response?.data) ? response.data : [];
  const guests = (guestsData ?? []) as any[];
  const outstandingPledges = pledges.filter((p: any) =>
    (p.remaining_amount ?? ((p.pledged_amount ?? 0) - (p.amount_paid ?? 0))) > 0
  );

  const totalPledged = summary?.total_pledged_tsh ?? 0;
  const totalPaid = summary?.total_collected_tsh ?? 0;
  const totalOutstanding = summary?.total_outstanding_tsh ?? 0;
  const totalPledgesCount = summary?.total_pledgers ?? 0;

  const bulkPledgeMutation = useMutation({
    mutationFn: (payload: { pledges: Array<{ guest_id: string; pledged_amount: number; payment_deadline?: string | null; notes?: string | null }> }) =>
      api.post(`/events/${eventId}/michango/bulk`, payload),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["michango", eventId] });
      qc.invalidateQueries({ queryKey: ["michango-summary", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      qc.invalidateQueries({ queryKey: ["guests-for-pledge", eventId] });
      const result = r?.data?.data ?? {};
      toast.success(`Created ${result.created ?? 0} pledge(s)${result.skipped ? `, skipped ${result.skipped}` : ""}`);
      if (Array.isArray(result.errors) && result.errors.length > 0) {
        toast.error(<span className="break-words">{result.errors.join("; ")}</span>);
      }
      resetPledgeForm();
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to add pledges"),
  });

  const exemptGuestMutation = useMutation({
    mutationFn: (guestId: string) => api.patch(`/events/${eventId}/guests/${guestId}`, { pledge_exempt: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["guests-for-pledge", eventId] });
      qc.invalidateQueries({ queryKey: ["michango-summary", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      resetPledgeForm();
      toast.success("Guest marked as Pledge Exempt");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to update guest"),
  });

  const paymentMutation = useMutation({
    mutationFn: (payload: { pledgeId: string; amount_paid: number }) =>
      api.post(`/events/${eventId}/michango/${payload.pledgeId}/payment`, { amount_paid: payload.amount_paid, payment_method: "manual" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["michango", eventId] });
      qc.invalidateQueries({ queryKey: ["michango-summary", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      qc.invalidateQueries({ queryKey: ["pledge-payments", eventId] });
      setPaymentOpen(null);
      toast.success("Payment recorded");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed"),
  });

  const bulkPaymentMutation = useMutation({
    mutationFn: (payload: { payments: Array<{ pledge_id: string; amount_paid: number; payment_method?: string; payment_reference?: string }> }) =>
      api.post(`/events/${eventId}/michango/payments/bulk`, payload),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["michango", eventId] });
      qc.invalidateQueries({ queryKey: ["michango-summary", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      qc.invalidateQueries({ queryKey: ["pledge-payments", eventId] });
      const result = r?.data?.data ?? {};
      setBulkPayResult(result);
      toast.success(`Recorded ${result.recorded ?? 0} of ${result.total ?? 0} payment(s)${result.failed ? `, ${result.failed} failed` : ""}`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed to record bulk payments"),
  });

  // Per-guest card issuing: issue, approve (family override), withdraw approval.
  const cardActionMutation = useMutation({
    mutationFn: ({ guestId, action }: { guestId: string; action: "issue" | "approve" | "withdraw" }) =>
      api.post(`/events/${eventId}/guests/${guestId}/${action === "issue" ? "issue-card" : action === "approve" ? "approve-card" : "withdraw-approval"}`, action === "approve" ? { note: null } : {}),
    onSuccess: (r: any, vars) => {
      qc.invalidateQueries({ queryKey: ["guests-for-pledge", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      if (vars.action === "issue" && r?.data?.data) setIssuedCard(r.data.data);
      toast.success(vars.action === "withdraw" ? "Approval withdrawn" : vars.action === "approve" ? "Card approved and issued" : "Check-in card issued");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Card action failed"),
  });

  const cardBatchMutation = useMutation({
    mutationFn: (payload: { guest_ids: string[]; channel: string; message?: string }) =>
      api.post(`/events/${eventId}/card-batches`, payload),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["card-batches", eventId] });
      qc.invalidateQueries({ queryKey: ["message-history", eventId] });
      qc.invalidateQueries({ queryKey: ["guests-for-pledge", eventId] });
      qc.invalidateQueries({ queryKey: ["michango", eventId] });
      const result = r?.data?.data ?? {};
      toast.success(`Cards sent to ${result.sent ?? 0} guest(s)${result.failed ? `, ${result.failed} failed` : ""}`);
      setCardBatchOpen(false);
      setSelectedCardGuestIds([]);
      setCardBatchMessage("");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed to send card batch"),
  });

  const sendGuestInvitationMutation = useMutation({
    mutationFn: ({ guestId, channel }: { guestId: string; channel: string }) =>
      api.post(`/events/${eventId}/invitations/send`, { guest_ids: [guestId], channel }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invitations", eventId] });
      qc.invalidateQueries({ queryKey: ["guests", eventId] });
      toast.success("Invitation card sent");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to send invitation"),
  });

  const generateGuestCard = async (guest: any) => {
    try {
      await api.post(`/events/${eventId}/invitations/generate`, { guest_ids: [guest.guest_id], overwrite: false });
      await qc.invalidateQueries({ queryKey: ["invitations", eventId] });
      const refreshed = (await api.get(`/events/${eventId}/invitations`)).data.data ?? [];
      const invitation = refreshed.find((item: any) => item.guest_id === guest.guest_id);
      if (!invitation) throw new Error("Invitation card was not generated");
      const guestRecord = guests.find((item: any) => item.id === guest.guest_id);
      setCardGuest({ ...guest, ...guestRecord, invitation });
      const qr = await api.get(`/events/${eventId}/invitations/${invitation.id}/qr`, { responseType: "blob" });
      setCardQrUrl(URL.createObjectURL(qr.data));
    } catch (e: any) {
      toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed to generate card");
    }
  };

  const openGuestCard = async (pledge: any) => {
    const invitation = invitations.find((item: any) => item.guest_id === pledge.guest_id);
    if (!invitation) {
      await generateGuestCard(pledge);
      return;
    }
    const guest = guests.find((item: any) => item.id === pledge.guest_id);
    setCardGuest({ ...pledge, ...guest, invitation });
    try {
      const qr = await api.get(`/events/${eventId}/invitations/${invitation.id}/qr`, { responseType: "blob" });
      setCardQrUrl(URL.createObjectURL(qr.data));
    } catch {
      setCardQrUrl(null);
    }
  };

  const reminderMutation = useMutation({
    mutationFn: (guestId: string) => api.post(`/events/${eventId}/michango/reminders`, { guest_ids: [guestId], statuses: ["pending", "partial", "overdue"], channel: "whatsapp" }),
    onSuccess: () => toast.success("Reminder sent"),
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed"),
  });

  const resetPledgeForm = () => {
    setAddOpen(false);
    setSelectedPledgeGuestIds([]);
    setPledgeGuestSearch("");
    setPledgeAmount("");
    setPledgeDueDate("");
    setPledgeNotes("");
    setIsPledgeExempt(false);
  };

  const toggleCardGuest = (guestId: string) => {
    setSelectedCardGuestIds((prev) =>
      prev.includes(guestId) ? prev.filter((id) => id !== guestId) : [...prev, guestId]
    );
  };

  const selectedCardGuestNames = selectedCardGuestIds.map((guestId) =>
    pledges.find((p: any) => p.guest_id === guestId)?.guest_name
      ?? guests.find((g: any) => g.id === guestId)?.full_name
      ?? guestId
  );

  const handleGuestToggle = (guestId: string) => {
    const next = selectedPledgeGuestIds.includes(guestId)
      ? selectedPledgeGuestIds.filter((id) => id !== guestId)
      : [...selectedPledgeGuestIds, guestId];
    setSelectedPledgeGuestIds(next);

    // The category hint/default only makes sense for a single guest.
    if (next.length !== 1) {
      setIsPledgeExempt(false);
      if (pledgeAmount === "0") setPledgeAmount("");
      return;
    }
    const guest = guests.find((g: any) => g.id === next[0]);
    if (!guest) return;
    const detectedAmount = CATEGORY_PLEDGE_DEFAULTS[guest.guest_category || "Regular"] ?? 50000;
    setIsPledgeExempt(detectedAmount === 0);
    setPledgeAmount(detectedAmount.toString());
  };

  const handleAddPledge = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPledgeGuestIds.length === 0) {
      toast.error("Select at least one guest");
      return;
    }
    if (isPledgeExempt) {
      if (selectedPledgeGuestIds.length !== 1) {
        toast.error("Pledge exemption applies to one guest at a time");
        return;
      }
      exemptGuestMutation.mutate(selectedPledgeGuestIds[0]);
      return;
    }
    const amountTsh = parseInt(pledgeAmount, 10);
    if (isNaN(amountTsh) || amountTsh <= 0) {
      toast.error("Please enter a valid pledge amount in TZS");
      return;
    }
    bulkPledgeMutation.mutate({
      pledges: selectedPledgeGuestIds.map((guestId) => ({
        guest_id: guestId,
        pledged_amount: amountTsh,
        payment_deadline: pledgeDueDate || null,
        notes: pledgeNotes || null,
      })),
    });
  };

  const progress = totalPledged > 0 ? (totalPaid / totalPledged) * 100 : 0;
  const availableGuests = guests.filter((g: any) => !g.pledge_exempt);
  const needle = pledgeGuestSearch.trim().toLowerCase();
  const filteredAvailableGuests = availableGuests.filter((g: any) =>
    !needle || [g.full_name, g.phone, g.guest_category].some((value) => String(value ?? "").toLowerCase().includes(needle))
  );
  const selectedGuest = selectedPledgeGuestIds.length === 1
    ? guests.find((g: any) => g.id === selectedPledgeGuestIds[0])
    : undefined;
  const paymentPledge = pledges.find((pledge: any) => pledge.id === paymentOpen);
  const detectedCategory = selectedGuest?.guest_category || "Regular";
  const detectedDefault = CATEGORY_PLEDGE_DEFAULTS[detectedCategory] ?? 50000;

  const getBulkPayRow = (pledgeId: string) => bulkPayRows[pledgeId] ?? { checked: false, amount: "" };
  const setBulkPayRow = (pledgeId: string, patch: Partial<{ checked: boolean; amount: string }>) =>
    setBulkPayRows((prev) => ({
      ...prev,
      [pledgeId]: { ...(prev[pledgeId] ?? { checked: false, amount: "" }), ...patch },
    }));

  const bulkPayEntries: Array<{ pledge_id: string; amount_paid: number; payment_method?: string; payment_reference?: string }> = outstandingPledges
    .filter((p: any) => getBulkPayRow(p.id).checked && Number(getBulkPayRow(p.id).amount) > 0)
    .map((p: any) => ({
      pledge_id: p.id,
      amount_paid: Number(getBulkPayRow(p.id).amount),
      payment_method: bulkPayMethod,
      payment_reference: bulkPayReference.trim() || undefined,
    }));
  const bulkPayTotal = bulkPayEntries.reduce((sum, entry) => sum + entry.amount_paid, 0);

  const openBulkPay = () => {
    setBulkPayRows({});
    setBulkPayResult(null);
    setBulkPayOpen(true);
  };
  const closeBulkPay = () => {
    setBulkPayOpen(false);
    setBulkPayResult(null);
    setBulkPayRows({});
    setBulkPayReference("");
  };
  const submitBulkPay = () => {
    if (bulkPayEntries.length === 0) {
      toast.error("Select at least one guest with a positive amount");
      return;
    }
    bulkPaymentMutation.mutate({ payments: bulkPayEntries });
  };

  const paymentStats = {
    total: payments.length,
    amount: payments.reduce((sum, p) => sum + (Number(p.amount_tsh) || 0), 0),
    batches: new Set(payments.map((p) => p.batch_id).filter(Boolean)).size,
    guests: new Set(payments.map((p) => p.guest_id ?? p.guest_name).filter(Boolean)).size,
  };
  const paymentNeedle = paymentHistorySearch.trim().toLowerCase();
  const filteredPayments = payments.filter((p) => {
    const matchesSearch = !paymentNeedle || [p.guest_name, p.payment_reference, p.notes]
      .some((value) => String(value ?? "").toLowerCase().includes(paymentNeedle));
    const matchesMethod = !paymentMethodFilter || p.payment_method === paymentMethodFilter;
    return matchesSearch && matchesMethod;
  });
  const paymentColumns: ColumnDef<PledgePayment>[] = [
    {
      key: "created_at",
      label: "Date/time",
      render: (p) => (
        <span className="block break-words text-slate-600">
          {formatDate(p.created_at)}{" "}
          <span className="text-slate-400">
            {new Date(p.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </span>
        </span>
      ),
    },
    { key: "guest_name", label: "Guest", render: (p) => <span className="block break-words font-medium text-slate-800">{p.guest_name ?? "—"}</span> },
    { key: "amount_tsh", label: "Amount (TZS)", render: (p) => <span className="block break-words font-semibold text-slate-900">{formatTsh(p.amount_tsh ?? 0)}</span> },
    { key: "payment_method", label: "Method", render: (p) => <Badge label={p.payment_method || "—"} variant="slate" /> },
    { key: "payment_reference", label: "Reference", render: (p) => <span className="block break-words font-mono text-xs text-slate-600">{p.payment_reference ?? "—"}</span> },
    { key: "recorded_by_name", label: "Recorded by", render: (p) => <span className="block break-words text-slate-600">{p.recorded_by_name ?? "—"}</span> },
    {
      key: "batch_id",
      label: "Batch",
      render: (p) => (
        <span className="block break-words font-mono text-xs text-slate-600" title={p.batch_id ?? undefined}>
          {p.batch_id ? p.batch_id.slice(0, 8) : "—"}
        </span>
      ),
    },
    { key: "notes", label: "Notes", render: (p) => <span className="block break-words text-slate-600">{p.notes ?? "—"}</span> },
  ];

  return (
    <div className="space-y-6">
      <Card title="Quick Pledge Settings">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-[200px]">
            <label className="mb-2 block text-sm font-medium text-slate-700">Default Pledge Amount (TZS)</label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-sm text-slate-500">TZS</span>
              <input type="number" value={defaultPledgeAmount} onChange={(e) => setDefaultPledgeAmount(parseInt(e.target.value) || 0)} className="w-full rounded-lg border border-slate-300 pl-12 pr-3 py-2 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20" />
            </div>
          </div>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> Add Pledge
          </Button>
          <Button size="sm" variant="outline" onClick={openBulkPay}>
            <Banknote className="mr-2 h-4 w-4" /> Bulk record payments
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={selectedCardGuestIds.length === 0}
            onClick={() => setCardBatchOpen(true)}
          >
            <Send className="mr-2 h-4 w-4" /> Send cards to selected ({selectedCardGuestIds.length})
          </Button>
        </div>
      </Card>

      {summary && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatCard title="Total Pledged" value={formatTsh(totalPledged)} icon={Banknote} color="blue" />
          <StatCard title="Collected" value={formatTsh(totalPaid)} icon={CheckCircle} color="green" />
          <StatCard title="Outstanding" value={formatTsh(totalOutstanding)} icon={AlertCircle} color="gold" />
          <StatCard title="Total Pledgers" value={totalPledgesCount} icon={Users} color="purple" />
        </div>
      )}

      {totalPledged > 0 && (
        <Card title="Collection Progress">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700">{formatTsh(totalPaid)} collected</span>
              <span className="font-bold text-slate-900">{progress.toFixed(1)}%</span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-gradient-to-r from-emerald-500 to-emerald-600 transition-all" style={{ width: `${Math.min(progress, 100)}%` }} />
            </div>
            <p className="text-xs text-slate-500">Target: {formatTsh(totalPledged)}</p>
          </div>
        </Card>
      )}

      <Card
        title={`Active Pledges (${pledges.length})`}
        action={
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedCardGuestIds(pledges.map((p: any) => p.guest_id))}
              disabled={pledges.length === 0}
            >
              Select all
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedCardGuestIds([])} disabled={selectedCardGuestIds.length === 0}>
              Clear selection
            </Button>
          </div>
        }
      >
        {isLoading ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading pledges...</p>
        ) : pledges.length === 0 ? (
          <div className="py-12 text-center">
            <Banknote className="mx-auto mb-3 h-12 w-12 text-slate-300" />
            <p className="text-sm text-slate-500">No active pledges recorded yet</p>
          </div>
        ) : (
          <div className="space-y-3">
            {pledges.map((p: any) => {
              const pledgedAmount = p.pledged_amount ?? 0;
              const paidAmount = p.amount_paid ?? 0;
              const remainingAmount = p.remaining_amount ?? (pledgedAmount - paidAmount);
              const paidPercent = pledgedAmount > 0 ? (paidAmount / pledgedAmount) * 100 : 0;
              const paymentStatus = p.payment_status ?? "pending";

              return (
                <div key={p.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="mb-2 flex items-start justify-between gap-4">
                    <div className="flex min-w-0 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selectedCardGuestIds.includes(p.guest_id)}
                        onChange={() => toggleCardGuest(p.guest_id)}
                        aria-label={`Select ${p.guest_name ?? "guest"} for card batch`}
                        className="mt-1 h-4 w-4 flex-shrink-0 rounded accent-gold-500"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 break-words">{p.guest_name}</p>
                        <p className="text-sm text-slate-600 break-words">
                          Pledged: {formatTsh(pledgedAmount)}
                          {p.payment_deadline && ` · Due ${formatDate(p.payment_deadline)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {paymentStatus !== "paid" && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => setPaymentOpen(p.id)}>Record Payment</Button>
                          <Button size="sm" variant="ghost" onClick={() => reminderMutation.mutate(p.guest_id)}><Bell className="h-4 w-4" /></Button>
                        </>
                      )}
                      {/* Per-guest card issuing (family approval policy) */}
                      {remainingAmount > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-gold-300 text-gold-700 hover:bg-gold-50"
                          onClick={() => cardActionMutation.mutate({ guestId: p.guest_id, action: "approve" })}
                          isLoading={cardActionMutation.isPending}
                          title={`Approve card with balance ${formatTsh(remainingAmount)}`}
                        >
                          <CheckCircle className="h-4 w-4 mr-1" /> Approve card
                        </Button>
                      )}
                      {paymentStatus === "paid" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-gold-300 text-gold-700 hover:bg-gold-50"
                          onClick={() => cardActionMutation.mutate({ guestId: p.guest_id, action: "issue" })}
                          isLoading={cardActionMutation.isPending}
                        >
                          <QrCode className="h-4 w-4 mr-1.5" /> Issue card
                        </Button>
                      )}

                      <Button
                        size="sm"
                        variant="outline"
                        className="border-gold-300 text-gold-700 hover:bg-gold-50"
                        onClick={() => sendCheckinMutation.mutate(p.guest_id)}
                        isLoading={sendCheckinMutation.isPending}
                        title="Send check-in details (card eligibility is validated by the server)"
                      >
                        <Send className="h-4 w-4 mr-1.5" /> Send card
                      </Button>
                      <Button size="sm" variant="outline" className="border-gold-300 text-gold-700 hover:bg-gold-50" onClick={() => router.push(`/events/${eventId}/guest/${p.guest_id}?kind=checkin`)}>
                        <QrCode className="h-4 w-4 mr-1.5" /> View Card
                      </Button>
                      <Badge label={paymentStatus === "paid" ? "Paid in full" : paymentStatus} variant={paymentStatus === "paid" ? "green" : paymentStatus === "overdue" ? "rose" : paymentStatus === "partial" ? "amber" : "slate"} />
                    </div>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.min(paidPercent, 100)}%` }} />
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-slate-500">
                    <span>{formatTsh(paidAmount)} paid</span>
                    <span className="font-semibold">{formatTsh(remainingAmount)} remaining</span>
                  </div>
                  {paymentStatus === "partial" && (
                    <p className="mt-1 text-xs font-medium text-amber-600">
                      Partial payment received: {formatTsh(remainingAmount)} remaining ({paidPercent.toFixed(1)}% complete)
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card
        title="Payment history"
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => qc.invalidateQueries({ queryKey: ["pledge-payments", eventId] })}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard title="Total payments" value={paymentStats.total} icon={CheckCircle} color="blue" />
          <StatCard title="Total recorded" value={formatTsh(paymentStats.amount)} icon={Banknote} color="green" />
          <StatCard title="Batches" value={paymentStats.batches} icon={FileText} color="gold" />
          <StatCard title="Guests" value={paymentStats.guests} icon={Users} color="purple" />
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <Input
              label="Search payments"
              value={paymentHistorySearch}
              onChange={(e) => setPaymentHistorySearch(e.target.value)}
              placeholder="Search guest, reference or notes"
              className="w-full"
            />
          </div>
          <div className="w-44">
            <Select
              label="Payment method"
              value={paymentMethodFilter}
              onChange={(e) => setPaymentMethodFilter(e.target.value)}
              aria-label="Filter payment history by method"
            >
              <option value="">All</option>
              <option value="manual">Manual</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="mpesa">M-Pesa</option>
              <option value="card">Card</option>
            </Select>
          </div>
        </div>
        <div className="mt-4">
          {paymentHistoryLoading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading payment history...</p>
          ) : (
            <DataTable
              data={filteredPayments}
              columns={paymentColumns}
              pageSize={300}
              showCheckboxes={false}
              showSearch={false}
              showFilters={false}
              sortField="created_at"
              sortDir="desc"
              emptyMessage="No payments recorded yet."
            />
          )}
        </div>
      </Card>

      <Modal isOpen={addOpen} onClose={resetPledgeForm} title="Add Pledge" size="md">
        <form onSubmit={handleAddPledge} className="space-y-4">
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <label className="block text-sm font-medium text-slate-700">Select Guests *</label>
              <span className="text-xs text-slate-500">{selectedPledgeGuestIds.length} selected</span>
            </div>
            <input
              type="text"
              value={pledgeGuestSearch}
              onChange={(e) => setPledgeGuestSearch(e.target.value)}
              placeholder="Search name, phone or category"
              className="mb-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20"
            />
            <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {filteredAvailableGuests.length === 0 ? (
                <p className="p-3 text-sm text-slate-500">No guests match your search.</p>
              ) : filteredAvailableGuests.map((g: any) => (
                <label key={g.id} className="flex cursor-pointer items-start gap-3 p-2.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={selectedPledgeGuestIds.includes(g.id)}
                    onChange={() => handleGuestToggle(g.id)}
                    className="mt-0.5 h-4 w-4 rounded accent-gold-500"
                  />
                  <span className="min-w-0 text-sm break-words">
                    <span className="font-medium text-slate-900">{g.full_name}</span>
                    <span className="block text-xs text-slate-500">{g.phone} · {g.guest_category || "Regular"}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-slate-500">Select one or more guests. The amount below applies to every selected guest.</p>
          </div>
          {selectedGuest && (
            <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600 border border-slate-200 break-words">
              <span className="font-semibold">Detected Category:</span> {detectedCategory}
              <br />
              <span className="font-semibold">Default Pledge:</span> TZS {detectedDefault.toLocaleString()}
              {isPledgeExempt && <span className="ml-2 font-bold text-emerald-600">(Exempt)</span>}
            </div>
          )}
          <div className={isPledgeExempt ? "opacity-50 pointer-events-none" : ""}>
            <label className="mb-2 block text-sm font-medium text-slate-700">Pledge Amount (TZS) *</label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-sm text-slate-500">TZS</span>
              <input type="number" value={pledgeAmount} onChange={(e) => setPledgeAmount(e.target.value)} placeholder="0" required={!isPledgeExempt} className="w-full rounded-lg border border-slate-300 pl-12 pr-3 py-2 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20" />
            </div>
          </div>
          <div className={isPledgeExempt ? "hidden" : "grid grid-cols-2 gap-4"}>
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">Due Date</label>
              <input type="date" value={pledgeDueDate} onChange={(e) => setPledgeDueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20" />
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">Notes</label>
              <input type="text" value={pledgeNotes} onChange={(e) => setPledgeNotes(e.target.value)} placeholder="Optional" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20" />
            </div>
          </div>
          <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <input
              type="checkbox"
              checked={isPledgeExempt}
              disabled={selectedPledgeGuestIds.length !== 1}
              onChange={(e) => setIsPledgeExempt(e.target.checked)}
              className="h-4 w-4 rounded accent-gold-500"
            />
            <span className="text-sm font-medium text-slate-700">Mark as pledge exempt (single guest only)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={resetPledgeForm}>Cancel</Button>
            <Button type="submit" isLoading={bulkPledgeMutation.isPending || exemptGuestMutation.isPending} variant={isPledgeExempt ? "outline" : "primary"}>
              {isPledgeExempt ? "Mark as Exempt" : selectedPledgeGuestIds.length > 1 ? `Add ${selectedPledgeGuestIds.length} Pledges` : "Add Pledge"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!paymentOpen} onClose={() => setPaymentOpen(null)} title="Record Payment" size="sm">
        <form onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget);
          const amount = parseInt(formData.get("amount") as string, 10) * 1000;
          paymentMutation.mutate({ pledgeId: paymentOpen!, amount_paid: amount });
        }} className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-medium text-slate-700">Amount Paid (TZS thousands)</label>
            <p className="mb-2 text-xs text-slate-500">Remaining: {formatTsh(paymentPledge?.remaining_amount ?? 0)}</p>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-sm text-slate-500">TZS</span>
              <input name="amount" type="number" min="1" max={Math.floor((paymentPledge?.remaining_amount ?? 0) / 1000)} placeholder="e.g. 50 for TZS 50,000" required className="w-full rounded-lg border border-slate-300 pl-12 pr-3 py-2 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setPaymentOpen(null)}>Cancel</Button>
            <Button type="submit" isLoading={paymentMutation.isPending}>Record Payment</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={bulkPayOpen} onClose={closeBulkPay} title="Record payments in bulk" size="lg">
        {bulkPayResult ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "Total", value: bulkPayResult.total ?? 0 },
                { label: "Recorded", value: bulkPayResult.recorded ?? 0 },
                { label: "Failed", value: bulkPayResult.failed ?? 0 },
              ].map((s) => (
                <div key={s.label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium uppercase text-slate-500">{s.label}</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{s.value}</p>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
                  <th className="px-3 py-2">Guest</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Status / message</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(bulkPayResult.results ?? []).map((r: any, i: number) => (
                    <tr key={r.index ?? i} className="align-top">
                      <td className="px-3 py-2 break-words">
                        {r.guest_name ?? pledges.find((p: any) => p.id === r.pledge_id)?.guest_name ?? r.pledge_id ?? "—"}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{formatTsh(r.amount_paid ?? r.new_amount_paid ?? 0)}</td>
                      <td className="px-3 py-2 break-words">
                        <span className={r.success ? "text-emerald-700" : "text-rose-700"}>
                          {r.status ?? (r.success ? "Recorded" : "Failed")}
                        </span>
                        {r.message && <span className="block break-words text-xs text-slate-600">{r.message}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" onClick={closeBulkPay}>Close</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select label="Payment method" value={bulkPayMethod} onChange={(e) => setBulkPayMethod(e.target.value)}>
                <option value="manual">Manual</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="mpesa">M-Pesa</option>
                <option value="card">Card</option>
              </Select>
              <Input
                label="Payment reference (optional)"
                value={bulkPayReference}
                onChange={(e) => setBulkPayReference(e.target.value)}
                placeholder="e.g. receipt or transaction ID"
              />
            </div>
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-700">Pledges with an outstanding balance</span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    type="button"
                    onClick={() => setBulkPayRows(Object.fromEntries(outstandingPledges.map((p: any) => [
                      p.id,
                      { checked: true, amount: getBulkPayRow(p.id).amount },
                    ])))}
                  >
                    Select all with remaining
                  </Button>
                  <Button size="sm" variant="ghost" type="button" onClick={() => setBulkPayRows({})}>Clear</Button>
                </div>
              </div>
              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
                    <th className="px-3 py-2"><span className="sr-only">Include</span></th>
                    <th className="px-3 py-2">Guest</th>
                    <th className="px-3 py-2">Pledged</th>
                    <th className="px-3 py-2">Paid</th>
                    <th className="px-3 py-2">Remaining</th>
                    <th className="px-3 py-2">Amount</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {outstandingPledges.length === 0 ? (
                      <tr><td colSpan={6} className="px-3 py-6 text-center text-sm text-slate-500">No pledges with an outstanding balance.</td></tr>
                    ) : outstandingPledges.map((p: any) => {
                      const remaining = p.remaining_amount ?? ((p.pledged_amount ?? 0) - (p.amount_paid ?? 0));
                      const row = getBulkPayRow(p.id);
                      return (
                        <tr key={p.id} className="align-top">
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={row.checked}
                              onChange={(e) => setBulkPayRow(p.id, { checked: e.target.checked })}
                              className="h-4 w-4 rounded accent-gold-500"
                              aria-label={`Include ${p.guest_name ?? "pledge"}`}
                            />
                          </td>
                          <td className="px-3 py-2 break-words">{p.guest_name ?? "—"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{formatTsh(p.pledged_amount ?? 0)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{formatTsh(p.amount_paid ?? 0)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{formatTsh(remaining)}</td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min="1"
                              value={row.amount}
                              onChange={(e) => setBulkPayRow(p.id, { amount: e.target.value })}
                              placeholder={String(remaining)}
                              className="w-32 rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-500/20"
                              aria-label={`Amount for ${p.guest_name ?? "pledge"}`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3 text-sm">
              <span className="font-medium text-slate-700">
                Total to record ({bulkPayEntries.length} payment{bulkPayEntries.length === 1 ? "" : "s"})
              </span>
              <span className="font-bold text-slate-900">{formatTsh(bulkPayTotal)}</span>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={closeBulkPay}>Cancel</Button>
              <Button onClick={submitBulkPay} isLoading={bulkPaymentMutation.isPending} disabled={bulkPayEntries.length === 0}>
                Record payments
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={cardBatchOpen} onClose={() => setCardBatchOpen(false)} title="Send check-in cards" size="md">
        <div className="space-y-4">
          <Select
            label="Channel"
            value={cardBatchChannel}
            onChange={(e) => setCardBatchChannel(e.target.value)}
          >
            <option value="auto">Auto (best available)</option>
            <option value="sms">SMS</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="email">Email</option>
          </Select>
          <div>
            <Textarea
              label="Message (optional)"
              rows={4}
              value={cardBatchMessage}
              onChange={(e) => setCardBatchMessage(e.target.value)}
              placeholder="You're invited! Use {{entry_code}} to check in at {{event_title}}."
            />
            <p className="mt-2 text-xs font-medium text-slate-500">Insert a variable:</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {CARD_BATCH_VARIABLES.map((variable) => (
                <button
                  key={variable}
                  type="button"
                  onClick={() => setCardBatchMessage((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${variable}`)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600 hover:bg-gold-50 hover:text-gold-700"
                >
                  {variable}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">
              Selected guests ({selectedCardGuestIds.length})
            </p>
            <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {selectedCardGuestNames.length === 0 ? (
                <p className="p-3 text-sm text-slate-500">No guests selected.</p>
              ) : selectedCardGuestNames.map((name, index) => (
                <p key={selectedCardGuestIds[index]} className="break-words px-3 py-2 text-sm text-slate-700">
                  {name}
                </p>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCardBatchOpen(false)}>Cancel</Button>
            <Button
              onClick={() => cardBatchMutation.mutate({
                guest_ids: selectedCardGuestIds,
                channel: cardBatchChannel,
                message: cardBatchMessage.trim() || undefined,
              })}
              isLoading={cardBatchMutation.isPending}
              disabled={selectedCardGuestIds.length === 0}
            >
              <Send className="mr-1.5 h-4 w-4" /> Send cards
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!issuedCard} onClose={() => setIssuedCard(null)} title="Check-in card issued" size="md">
        {issuedCard && (
          <div className="space-y-4">
            {pledges.find((p: any) => p.guest_id === issuedCard.guest_id)?.guest_name && (
              <p className="text-sm font-semibold text-slate-900 break-words">
                {pledges.find((p: any) => p.guest_id === issuedCard.guest_id).guest_name}
              </p>
            )}
            <div className="flex flex-col items-center gap-3 rounded-lg border border-slate-200 bg-white p-4">
              {issuedCard.qr_url ? (
                <img src={issuedCard.qr_url} alt="Check-in QR" className="h-48 w-48" />
              ) : (
                <p className="text-xs text-slate-500">QR preview unavailable</p>
              )}
              <p className="text-xs font-medium text-slate-500">Entry code</p>
              <p className="w-full rounded-lg bg-slate-50 px-4 py-3 text-center font-mono text-2xl font-bold tracking-widest text-slate-900 break-all">
                {issuedCard.entry_code || "—"}
              </p>
              {issuedCard.check_in_link && (
                <a
                  href={issuedCard.check_in_link}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full text-center text-xs font-medium text-gold-700 hover:underline break-all"
                >
                  {issuedCard.check_in_link}
                </a>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => sendCheckinMutation.mutate(issuedCard.guest_id, {
                  onSuccess: () => {
                    qc.invalidateQueries({ queryKey: ["michango", eventId] });
                    qc.invalidateQueries({ queryKey: ["invitations", eventId] });
                  },
                })}
                isLoading={sendCheckinMutation.isPending}
              >
                <Send className="h-4 w-4 mr-1.5" /> Send card
              </Button>
              <Button variant="outline" onClick={() => router.push(`/events/${eventId}/guest/${issuedCard.guest_id}?kind=checkin`)}>
                <QrCode className="h-4 w-4 mr-1.5" /> View full card
              </Button>
              <Button variant="ghost" onClick={() => setIssuedCard(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!cardGuest} onClose={() => { setCardGuest(null); if (cardQrUrl) URL.revokeObjectURL(cardQrUrl); setCardQrUrl(null); }} title={`Guest Card — ${cardGuest?.guest_name ?? ""}`} size="md">
        {cardGuest && (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <p className="font-semibold">Payment complete</p>
              <p className="text-xs">This guest has paid the pledge in full. Send the check-in card below.</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div><p className="text-xs font-medium text-slate-500">Device Type</p><p className="font-semibold text-slate-900">{cardGuest.device_type === "feature_phone" ? "Feature Phone" : "Smartphone"}</p></div>
                <div><p className="text-xs font-medium text-slate-500">Contact Method</p><p className="font-semibold text-slate-900">{cardGuest.contact_method || "—"}</p></div>
                <div><p className="text-xs font-medium text-slate-500">Phone</p><p className="font-semibold text-slate-900">{cardGuest.phone || "—"}</p></div>
                <div><p className="text-xs font-medium text-slate-500">Email</p><p className="font-semibold text-slate-900">{cardGuest.email || "—"}</p></div>
              </div>
            </div>
            {cardGuest.invitation?.scan_url && cardGuest.invitation?.scan_payload && (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-slate-200 bg-white p-4">
                {cardGuest.device_type === "feature_phone" ? (
                  <p className="rounded-lg bg-slate-50 px-5 py-4 font-mono text-xl font-bold tracking-[0.3em] text-slate-800">{cardGuest.invitation.scan_payload}</p>
                ) : cardQrUrl ? <img src={cardQrUrl} alt="Guest check-in QR code" className="h-48 w-48" /> : <p className="text-xs text-slate-500">QR preview unavailable</p>}
                <a href={`/events/${router.query.id}/guest/${cardGuest.guest_id}`} target="_blank" rel="noreferrer" className="text-xs font-medium text-gold-700 hover:underline">Open Check-in Card</a>
                {cardGuest.device_type === "feature_phone" && <p className="text-xs text-slate-500">SMS check-in token (human-readable code)</p>}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {cardGuest.device_type === "feature_phone" ? (
                <>
                  <Button variant="outline" onClick={() => sendGuestInvitationMutation.mutate({ guestId: cardGuest.guest_id, channel: "sms" })} isLoading={sendGuestInvitationMutation.isPending}><Smartphone className="h-4 w-4" /> Send SMS</Button>
                  {cardGuest.email && <Button variant="outline" onClick={() => sendGuestInvitationMutation.mutate({ guestId: cardGuest.guest_id, channel: "email" })} isLoading={sendGuestInvitationMutation.isPending}><Mail className="h-4 w-4" /> Send Email</Button>}
                </>
              ) : (
                <>
                  <Button variant="outline" onClick={() => sendGuestInvitationMutation.mutate({ guestId: cardGuest.guest_id, channel: "whatsapp" })} isLoading={sendGuestInvitationMutation.isPending}><Send className="h-4 w-4" /> Send WhatsApp</Button>
                  {cardGuest.email && <Button variant="outline" onClick={() => sendGuestInvitationMutation.mutate({ guestId: cardGuest.guest_id, channel: "email" })} isLoading={sendGuestInvitationMutation.isPending}><Mail className="h-4 w-4" /> Send Email</Button>}
                </>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ============================================================================
// GUESTS TAB (WITH BULK ACTIONS)
// ============================================================================
// ============================================================================
// TICKETS TAB
// ============================================================================
function TicketsTab({ eventId }: { eventId: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [saleOpen, setSaleOpen] = useState(false);
  const [payTarget, setPayTarget] = useState<any | null>(null);

  const invalidateTickets = () => {
    qc.invalidateQueries({ queryKey: ["event-ticket-types", eventId] });
    qc.invalidateQueries({ queryKey: ["event-ticket-orders", eventId] });
    qc.invalidateQueries({ queryKey: ["event-tickets", eventId] });
    qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
  };

  const { data: ticketTypes = [], isLoading: typesLoading } = useQuery<any[]>({
    queryKey: ["event-ticket-types", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/ticket-types`)).data.data ?? [],
  });

  const { data: orders = [], isLoading: ordersLoading } = useQuery<any[]>({
    queryKey: ["event-ticket-orders", eventId],
    queryFn: async () =>
      (await api.get(`/events/${eventId}/orders?order_type=ticket`)).data.data ?? [],
  });

  const { data: tickets = [], isLoading: ticketsLoading } = useQuery<any[]>({
    queryKey: ["event-tickets", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/tickets`)).data.data ?? [],
  });

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.post(`/events/${eventId}/ticket-types`, payload),
    onSuccess: () => {
      invalidateTickets();
      setCreateOpen(false);
      toast.success("Ticket type created");
    },
    onError: (e: any) =>
      toast.error(e?.response?.data?.error?.message ?? "Failed to create ticket type"),
  });

  const saleMutation = useMutation({
    mutationFn: (payload: any) => api.post(`/events/${eventId}/box-office/sale`, payload),
    onSuccess: (r: any) => {
      invalidateTickets();
      setSaleOpen(false);
      toast.success(`Sale recorded: ${r?.data?.data?.order_number ?? "order created"}`);
    },
    onError: (e: any) =>
      toast.error(e?.response?.data?.error?.message ?? "Failed to record sale"),
  });

  const payMutation = useMutation({
    mutationFn: ({ orderId, payload }: { orderId: string; payload: any }) =>
      api.post(`/events/${eventId}/orders/${orderId}/pay`, payload),
    onSuccess: () => {
      invalidateTickets();
      setPayTarget(null);
      toast.success("Payment recorded");
    },
    onError: (e: any) =>
      toast.error(e?.response?.data?.error?.message ?? "Failed to record payment"),
  });

  const cancelMutation = useMutation({
    mutationFn: (orderId: string) => api.post(`/events/${eventId}/orders/${orderId}/cancel`),
    onSuccess: () => {
      invalidateTickets();
      toast.success("Order cancelled");
    },
    onError: (e: any) =>
      toast.error(e?.response?.data?.error?.message ?? "Failed to cancel order"),
  });

  const handleCreate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (name: string) =>
      (form.elements.namedItem(name) as HTMLInputElement).value;
    const iso = (name: string) => {
      const raw = value(name);
      return raw ? new Date(raw).toISOString() : undefined;
    };
    createMutation.mutate({
      name: value("name").trim(),
      description: value("description").trim() || undefined,
      price_tsh: Number(value("price_tsh")),
      quantity_total: Number(value("quantity_total")),
      zone: value("zone").trim() || undefined,
      sales_start: iso("sales_start"),
      sales_end: iso("sales_end"),
      is_active: (form.elements.namedItem("is_active") as HTMLInputElement).checked,
    });
  };

  const handleSale = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (name: string) =>
      (form.elements.namedItem(name) as HTMLInputElement).value;
    saleMutation.mutate({
      ticket_type_id: value("ticket_type_id"),
      quantity: Number(value("quantity")),
      customer_name: value("customer_name").trim(),
      customer_phone: value("customer_phone").trim(),
      payment_method: (form.elements.namedItem("payment_method") as HTMLSelectElement).value,
      payment_reference: value("payment_reference").trim() || undefined,
    });
  };

  const handlePay = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!payTarget) return;
    const form = event.currentTarget;
    const value = (name: string) =>
      (form.elements.namedItem(name) as HTMLInputElement).value;
    payMutation.mutate({
      orderId: payTarget.id,
      payload: {
        amount_tsh: Number(value("amount_tsh")),
        payment_method: (form.elements.namedItem("payment_method") as HTMLSelectElement).value,
        payment_reference: value("payment_reference").trim() || undefined,
      },
    });
  };

  const totalSold = ticketTypes.reduce((sum, type) => sum + (type.quantity_sold ?? 0), 0);
  const totalRevenue = orders.reduce(
    (sum, order) => sum + (order.amount_paid ?? 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Ticket types", value: ticketTypes.length },
          { label: "Tickets sold", value: totalSold },
          { label: "Ticket orders", value: orders.length },
          { label: "Collected", value: formatTZS(totalRevenue) },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              {stat.label}
            </p>
            <p className="mt-1 text-lg font-black text-navy-950">{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => router.push(`/tickets/${eventId}`)}>
          <Ticket className="h-3.5 w-3.5" /> Public ticket page
        </Button>
        <Button variant="outline" size="sm" onClick={() => setSaleOpen(true)}>
          <Banknote className="h-3.5 w-3.5" /> Box office sale
        </Button>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3.5 w-3.5" /> New ticket type
        </Button>
      </div>

      <Card title="Ticket types">
        {typesLoading ? (
          <p className="py-4 text-sm text-slate-500">Loading…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Zone</th>
                  <th className="px-3 py-2">Price</th>
                  <th className="px-3 py-2">Sold / Total</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ticketTypes.map((type) => (
                  <tr key={type.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3">
                      <p className="font-semibold text-slate-900">{type.name}</p>
                      {type.description && (
                        <p className="text-xs text-slate-500">{type.description}</p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600">{type.zone ?? "—"}</td>
                    <td className="px-3 py-3 font-semibold text-slate-900">
                      {formatTZS(type.price_tsh)}
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      {type.quantity_sold} / {type.quantity_total}
                    </td>
                    <td className="px-3 py-3">
                      <Badge
                        label={type.is_active ? "active" : "inactive"}
                        variant={type.is_active ? "green" : "slate"}
                      />
                    </td>
                  </tr>
                ))}
                {ticketTypes.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No ticket types yet. Create one to start selling tickets.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Ticket orders">
        {ordersLoading ? (
          <p className="py-4 text-sm text-slate-500">Loading…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-3 py-2">Order</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Paid</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Method</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((order) => {
                  const remaining = Math.max(0, (order.amount_tsh ?? 0) - (order.amount_paid ?? 0));
                  const canModify = order.status !== "paid" && order.status !== "cancelled";
                  return (
                    <tr key={order.id} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-mono text-xs text-slate-700">
                        {order.order_number}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-slate-900">{order.customer_name}</p>
                        <p className="text-xs text-slate-500">{order.customer_phone ?? "—"}</p>
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-900">
                        {formatTZS(order.amount_tsh)}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{formatTZS(order.amount_paid)}</td>
                      <td className="px-3 py-3">
                        <Badge label={order.status} />
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {order.payment_method ?? "—"}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-500">
                        {formatDate(order.created_at)}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={!canModify || remaining <= 0}
                            onClick={() => setPayTarget(order)}
                            className="rounded p-1 text-emerald-600 hover:bg-emerald-50 disabled:opacity-30"
                            title="Record payment"
                          >
                            <Banknote className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={!canModify}
                            onClick={() => {
                              if (window.confirm(`Cancel order ${order.order_number}?`)) {
                                cancelMutation.mutate(order.id);
                              }
                            }}
                            className="rounded p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-30"
                            title="Cancel order"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-slate-400">
                      No ticket orders yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Tickets (${tickets.length})`}>
        {ticketsLoading ? (
          <p className="py-4 text-sm text-slate-500">Loading…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-3 py-2">Ticket number</th>
                  <th className="px-3 py-2">Holder</th>
                  <th className="px-3 py-2">Phone</th>
                  <th className="px-3 py-2">Zone</th>
                  <th className="px-3 py-2">Seat</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tickets.map((ticket) => (
                  <tr key={ticket.id} className="hover:bg-slate-50">
                    <td className="px-3 py-3 font-mono text-xs text-slate-700">
                      {ticket.ticket_number}
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-900">
                      {ticket.holder_name ?? "—"}
                    </td>
                    <td className="px-3 py-3 text-slate-600">{ticket.holder_phone ?? "—"}</td>
                    <td className="px-3 py-3 text-slate-600">{ticket.zone ?? "—"}</td>
                    <td className="px-3 py-3 text-slate-600">{ticket.seat_number ?? "—"}</td>
                    <td className="px-3 py-3">
                      <Badge label={ticket.status} />
                    </td>
                  </tr>
                ))}
                {tickets.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No tickets issued yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New ticket type"
        size="md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input label="Name *" name="name" required placeholder="e.g. VIP" />
          <Input label="Description" name="description" placeholder="Optional details" />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Price (TZS) *" name="price_tsh" type="number" min="0" required />
            <Input label="Quantity *" name="quantity_total" type="number" min="1" required />
          </div>
          <Input label="Zone" name="zone" placeholder="Optional zone / section" />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Sales start" name="sales_start" type="datetime-local" />
            <Input label="Sales end" name="sales_end" type="datetime-local" />
          </div>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              name="is_active"
              defaultChecked
              className="h-4 w-4 rounded accent-gold-500"
            />
            <span className="text-sm font-medium text-slate-700">Active (on sale)</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create ticket type
            </Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={saleOpen} onClose={() => setSaleOpen(false)} title="Box office sale" size="md">
        <form onSubmit={handleSale} className="space-y-4">
          <Select label="Ticket type *" name="ticket_type_id" required defaultValue="">
            <option value="" disabled>
              Select a ticket type
            </option>
            {ticketTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name} — {formatTZS(type.price_tsh)}
              </option>
            ))}
          </Select>
          <Input label="Quantity *" name="quantity" type="number" min="1" defaultValue={1} required />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Customer name *" name="customer_name" required />
            <Input label="Customer phone *" name="customer_phone" type="tel" required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Select label="Payment method" name="payment_method" defaultValue="cash">
              <option value="cash">Cash</option>
              <option value="mpesa">M-Pesa</option>
              <option value="airtel_money">Airtel Money</option>
              <option value="tigo_pesa">Tigo Pesa</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank transfer</option>
            </Select>
            <Input label="Payment reference" name="payment_reference" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setSaleOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saleMutation.isPending} disabled={ticketTypes.length === 0}>
              Record sale
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!payTarget}
        onClose={() => setPayTarget(null)}
        title={`Record payment — ${payTarget?.order_number ?? ""}`}
        size="sm"
      >
        {payTarget && (
          <form onSubmit={handlePay} className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-3 text-sm">
              <p className="text-slate-600">
                Outstanding:{" "}
                <strong className="text-navy-950">
                  {formatTZS(
                    Math.max(0, (payTarget.amount_tsh ?? 0) - (payTarget.amount_paid ?? 0))
                  )}
                </strong>
              </p>
            </div>
            <Input
              label="Amount (TZS) *"
              name="amount_tsh"
              type="number"
              min="1"
              max={Math.max(0, (payTarget.amount_tsh ?? 0) - (payTarget.amount_paid ?? 0))}
              defaultValue={Math.max(0, (payTarget.amount_tsh ?? 0) - (payTarget.amount_paid ?? 0))}
              required
            />
            <Select label="Payment method" name="payment_method" defaultValue="cash">
              <option value="cash">Cash</option>
              <option value="mpesa">M-Pesa</option>
              <option value="airtel_money">Airtel Money</option>
              <option value="tigo_pesa">Tigo Pesa</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank transfer</option>
            </Select>
            <Input label="Payment reference" name="payment_reference" />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => setPayTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={payMutation.isPending}>
                Record payment
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ============================================================================
// GUESTS TAB
// ============================================================================
function GuestsTab({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const { sendCheckinBulkMutation } = useSendCheckinMutations(eventId);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importReport, setImportReport] = useState<any | null>(null);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [selectedGuests, setSelectedGuests] = useState<Set<string>>(new Set());
  const [bulkActionOpen, setBulkActionOpen] = useState(false);
  const [bulkActionType, setBulkActionType] = useState<string>("");
  const [reminderChannel, setReminderChannel] = useState<string>("sms");
  const [pledgeChannel, setPledgeChannel] = useState<string>("whatsapp");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [deviceTypeFilter, setDeviceTypeFilter] = useState("");
  const [pledgeFilter, setPledgeFilter] = useState("");
  const [missingContactFilter, setMissingContactFilter] = useState(false);
  const [editGuest, setEditGuest] = useState<any | null>(null);
  const [contactGuest, setContactGuest] = useState<any | null>(null);

  const { data: response, isLoading } = useQuery({
    queryKey: ["guests", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/guests?per_page=100`)).data,
  });

  const { data: invitations = [] } = useQuery({
    queryKey: ["invitations", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/invitations`)).data.data,
  });

  const { data: pledgeResponse = [] } = useQuery({
    queryKey: ["guest-pledge-status", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/michango?per_page=500`)).data.data,
  });

  const guests = (response?.data ?? []) as any[];
  const guestRows = guests.map((guest: any) => ({
    ...guest,
    invitation: invitations.find((invitation: any) => invitation.guest_id === guest.id),
    pledge: pledgeResponse.find((pledge: any) => pledge.guest_id === guest.id),
  }));

  const isMissingContact = (guest: any) => !String(guest?.phone ?? "").trim() && !String(guest?.email ?? "").trim();
  const missingContactCount = guestRows.filter(isMissingContact).length;

  const visibleGuests = guestRows.filter((guest: any) => {
    const needle = search.trim().toLowerCase();
    const matchesSearch = !needle || [guest.full_name, guest.phone, guest.table_number, guest.email].some((value) => String(value ?? "").toLowerCase().includes(needle));
    return matchesSearch
      && (!categoryFilter || guest.guest_category === categoryFilter)
      && (!deviceTypeFilter || guest.device_type === deviceTypeFilter)
      && (!pledgeFilter || guest.pledge?.payment_status === pledgeFilter)
      && (!missingContactFilter || isMissingContact(guest));
  });

  const clearFilters = () => {
    setSearch("");
    setCategoryFilter("");
    setDeviceTypeFilter("");
    setPledgeFilter("");
    setMissingContactFilter(false);
  };

  const sendInvitationsMutation = useMutation({
    mutationFn: async (payload: { guest_ids: string[]; channel?: string }) => {
      await api.post(`/events/${eventId}/invitations/generate`, { guest_ids: payload.guest_ids, overwrite: false });
      return api.post(`/events/${eventId}/invitations/send`, payload);
    },
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["guests", eventId] });
      qc.invalidateQueries({ queryKey: ["invitations", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      setSelectedGuests(new Set());
      setBulkActionOpen(false);
      toast.success(`Invitations sent to ${r.data.data?.sent ?? selectedGuests.size} guests`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to send invitations"),
  });

  const generateLinksMutation = useMutation({
    mutationFn: (payload: { guest_ids: string[] }) => api.post(`/events/${eventId}/invitations/generate`, payload),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["guests", eventId] });
      setSelectedGuests(new Set());
      setBulkActionOpen(false);
      qc.invalidateQueries({ queryKey: ["invitations", eventId] });
      toast.success(`Invitation links generated`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to generate links"),
  });

  const sendReminderMutation = useMutation({
    mutationFn: (payload: { guest_ids: string[]; channel: string; message?: string }) =>
      api.post(`/events/${eventId}/broadcast`, { recipient_type: "guests", guest_ids: payload.guest_ids, channel: payload.channel, message: payload.message || `Reminder: You're invited to our event! Please check your invitation.` }),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["guests", eventId] });
      setSelectedGuests(new Set());
      setBulkActionOpen(false);
      toast.success(`Reminders sent via ${reminderChannel} to ${r.data.data?.sent ?? selectedGuests.size} guests`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to send reminders"),
  });

  const addMutation = useMutation({
    mutationFn: (payload: any) => api.post(`/events/${eventId}/guests`, payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["guests", eventId] }); setAddOpen(false); toast.success("Guest added"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed"),
  });

  const updateMutation = useMutation({
    mutationFn: ({ guestId, payload }: { guestId: string; payload: any }) => api.put(`/events/${eventId}/guests/${guestId}`, payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["guests", eventId] }); setEditGuest(null); toast.success("Guest updated"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to update guest"),
  });

  const contactMutation = useMutation({
    mutationFn: ({ guestId, payload }: { guestId: string; payload: any }) => api.put(`/events/${eventId}/guests/${guestId}`, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["guests", eventId] });
      qc.invalidateQueries({ queryKey: ["guests-for-pledge", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      setContactGuest(null);
      toast.success("Contact details saved");
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to save contact details"),
  });

  const deleteMutation = useMutation({
    mutationFn: (guestId: string) => api.delete(`/events/${eventId}/guests/${guestId}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["guests", eventId] }); toast.success("Guest removed"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to remove guest"),
  });

  const downloadTemplate = async () => {
    try {
      const r = await api.get(`/events/${eventId}/guests/template`, { responseType: "blob" });
      const url = window.URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `guest-import-template-${eventId}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success("Template downloaded");
    } catch {
      toast.error("Failed to download template");
    }
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!csvFile) throw new Error("No CSV file selected");
      const form = new FormData();
      form.append("file", csvFile);
      return api.post(`/events/${eventId}/guests/import`, form, { headers: { "Content-Type": "multipart/form-data" } });
    },
    onSuccess: (r: any) => {
      const result = r.data?.data ?? r.data;
      qc.invalidateQueries({ queryKey: ["guests", eventId] });
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      setImportOpen(false);
      setCsvFile(null);
      setImportReport(result);
      const imported = result?.imported ?? 0;
      const skipped = result?.skipped ?? 0;
      toast.success(`Imported ${imported} guest(s)${skipped ? `, skipped ${skipped}` : ""}`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Import failed"),
  });

  const toggleGuest = (guestId: string) => {
    const newSet = new Set(selectedGuests);
    if (newSet.has(guestId)) newSet.delete(guestId);
    else newSet.add(guestId);
    setSelectedGuests(newSet);
  };

  const toggleSelectAll = () => {
    if (selectedGuests.size === guests.length) setSelectedGuests(new Set());
    else setSelectedGuests(new Set(guests.map((g: any) => g.id)));
  };

  const handleBulkAction = (action: string, guestId?: string) => {
    if (guestId) setSelectedGuests(new Set([guestId]));
    setBulkActionType(action);
    setBulkActionOpen(true);
  };

  const executeBulkAction = () => {
    const guestIds = Array.from(selectedGuests);
    if (bulkActionType === "send_invitation") {
      sendInvitationsMutation.mutate({ guest_ids: guestIds, channel: pledgeChannel });
    } else if (bulkActionType === "generate_links") {
      generateLinksMutation.mutate({ guest_ids: guestIds });
    } else if (bulkActionType === "send_reminder") {
      sendReminderMutation.mutate({ guest_ids: guestIds, channel: reminderChannel });
    }
  };

  const deleteSelected = async () => {
    const ids = Array.from(selectedGuests);
    for (const guestId of ids) await deleteMutation.mutateAsync(guestId);
    setSelectedGuests(new Set());
  };

  const handleUpdateGuest = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editGuest) return;
    const form = event.currentTarget;
    updateMutation.mutate({
      guestId: editGuest.id,
      payload: {
        full_name: (form.elements.namedItem("full_name") as HTMLInputElement).value,
        phone: (form.elements.namedItem("phone") as HTMLInputElement).value,
        email: (form.elements.namedItem("email") as HTMLInputElement).value || undefined,
        guest_category: (form.elements.namedItem("guest_category") as HTMLSelectElement).value,
        table_number: (form.elements.namedItem("table_number") as HTMLInputElement).value || undefined,
        contact_method: (form.elements.namedItem("contact_method") as HTMLSelectElement).value,
      },
    });
  };

  const columns: ColumnDef<any>[] = [
    { key: "select", label: " ", render: (g) => (<button onClick={() => toggleGuest(g.id)} className="p-1">{selectedGuests.has(g.id) ? <CheckSquare className="h-4 w-4 text-gold-600" /> : <Square className="h-4 w-4 text-slate-400" />}</button>) },
    { key: "full_name", label: "Name", sortable: true, render: (g) => <span className="font-medium text-slate-900">{g.full_name}</span> },
    { key: "phone", label: "Phone", sortable: true, render: (g) => <span className="text-slate-500">{g.phone}</span> },
    { key: "device_type", label: "Device", render: (g) => <Badge label={g.device_type === "feature_phone" ? "Feature phone" : "Smartphone"} variant={g.device_type === "feature_phone" ? "amber" : "green"} /> },
    { key: "guest_category", label: "Category", render: (g) => <Badge label={g.guest_category ?? "Regular"} variant="blue" /> },
    { key: "table_number", label: "Table", render: (g) => <span className="text-slate-600">{g.table_number ?? "—"}</span> },
    {
      key: "invitation_status", label: "Invitation", render: (g) => {
        const status = g.invitation_status ?? "pending";
        const variants: Record<string, string> = { sent: "blue", opened: "purple", confirmed: "green", declined: "rose", pending: "slate" };
        return <Badge label={status} variant={variants[status] ?? "slate"} />;
      }
    },
    { key: "pledge_status", label: "Pledge", render: (g) => <Badge label={g.pledge ? (g.pledge.payment_status === "paid" ? "Paid in full" : g.pledge.payment_status) : "No pledge"} variant={g.pledge?.payment_status === "paid" ? "green" : g.pledge?.payment_status === "partial" ? "amber" : "slate"} /> },
    {
      key: "actions", label: " ", render: (g) => (
        <div className="flex items-center gap-1">
          <button onClick={() => { if (!g.invitation?.public_url) return toast.error("Generate an invitation link first"); navigator.clipboard.writeText(g.invitation.public_url).then(() => toast.success("Invitation link copied")); }} className="rounded p-1 text-slate-500 hover:bg-slate-100" title="Copy invitation link"><Copy className="h-4 w-4" /></button>
          <button onClick={() => handleBulkAction("send_reminder", g.id)} className="rounded p-1 text-gold-600 hover:bg-gold-50" title="Send reminder"><Bell className="h-4 w-4" /></button>
          <button onClick={() => handleBulkAction("send_invitation", g.id)} className="rounded p-1 text-sky-600 hover:bg-sky-50" title="Send invitation"><Send className="h-4 w-4" /></button>
          {isMissingContact(g) && (
            <button onClick={() => setContactGuest(g)} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-50" title="Add phone or email"><Smartphone className="h-3.5 w-3.5" /> Add contact</button>
          )}
          <button onClick={() => setEditGuest(g)} className="rounded p-1 text-slate-500 hover:bg-slate-100" title="Edit guest"><Pencil className="h-4 w-4" /></button>
          <button onClick={() => { if (window.confirm(`Remove ${g.full_name}?`)) deleteMutation.mutate(g.id); }} className="rounded p-1 text-rose-600 hover:bg-rose-50" title="Remove guest"><Trash2 className="h-4 w-4" /></button>
        </div>
      )
    },
  ];

  const handleSaveContact = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!contactGuest) return;
    const form = event.currentTarget;
    const phone = (form.elements.namedItem("phone") as HTMLInputElement).value.trim();
    const email = (form.elements.namedItem("email") as HTMLInputElement).value.trim();
    if (!phone && !email) {
      toast.error("Add a phone number or email address");
      return;
    }
    contactMutation.mutate({ guestId: contactGuest.id, payload: { phone, email: email || undefined } });
  };

  const handleAddGuest = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    addMutation.mutate({
      full_name: (f.elements.namedItem("full_name") as HTMLInputElement).value,
      phone: (f.elements.namedItem("phone") as HTMLInputElement).value,
      email: (f.elements.namedItem("email") as HTMLInputElement).value || undefined,
      whatsapp_phone: (f.elements.namedItem("whatsapp_phone") as HTMLInputElement).value || undefined,
      table_number: (f.elements.namedItem("table_number") as HTMLInputElement).value || undefined,
      guest_category: (f.elements.namedItem("guest_category") as HTMLSelectElement).value || undefined,
      plus_one_allowed: (f.elements.namedItem("plus_one_allowed") as HTMLInputElement).checked,
      contact_method: (f.elements.namedItem("contact_method") as HTMLSelectElement).value || "whatsapp",
      device_type: (f.elements.namedItem("device_type") as HTMLSelectElement).value || "smartphone",
      pledge_exempt: (f.elements.namedItem("pledge_exempt") as HTMLInputElement).checked,
    });
  };

  const hasSentInvitations = guestRows.some((g: any) => g.invitation?.status === "sent" || g.invitation?.status === "opened");

  return (
    <Card title={`Guests (${guests.length})`}>
      {selectedGuests.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold-200 bg-gold-50 p-3">
          <div className="flex items-center gap-2">
            <CheckSquare className="h-5 w-5 text-gold-600" />
            <span className="text-sm font-semibold text-slate-900">{selectedGuests.size} guest(s) selected</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => handleBulkAction("send_invitation")}><Mail className="h-3.5 w-3.5" /> Send Pledge Card</Button>
            <Button
              size="sm"
              variant="outline"
              isLoading={sendCheckinBulkMutation.isPending}
              onClick={() => sendCheckinBulkMutation.mutate(Array.from(selectedGuests), {
                onSuccess: () => {
                  qc.invalidateQueries({ queryKey: ["guests", eventId] });
                  setSelectedGuests(new Set());
                },
              })}
            >
              <Send className="h-3.5 w-3.5" /> Send check-in details
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleBulkAction("generate_links")}><QrCode className="h-3.5 w-3.5" /> Generate Links</Button>
            {hasSentInvitations && <Button size="sm" variant="outline" onClick={() => handleBulkAction("send_reminder")}><Bell className="h-3.5 w-3.5" /> Send Reminder</Button>}
            <Button size="sm" variant="ghost" onClick={() => setSelectedGuests(new Set())}>Clear selection</Button>
            <Button size="sm" variant="danger" onClick={() => { if (window.confirm(`Remove ${selectedGuests.size} guest(s)?`)) deleteSelected(); }} isLoading={deleteMutation.isPending}><Trash2 className="h-3.5 w-3.5" /> Remove</Button>
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button onClick={toggleSelectAll} className="p-1">
            {selectedGuests.size === guests.length && guests.length > 0 ? <CheckSquare className="h-5 w-5 text-gold-600" /> : <Square className="h-5 w-5 text-slate-400" />}
          </button>
          <span className="text-sm text-slate-600">Select all guests</span>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Input label="Search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, phone, table" />
          <Select label="Category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
            <option value="">All categories</option><option value="VIP">VIP</option><option value="Regular">Regular</option><option value="Special Guest">Special guest</option><option value="Staff">Staff</option>
          </Select>
          <Select label="Device type" value={deviceTypeFilter} onChange={(event) => setDeviceTypeFilter(event.target.value)}>
            <option value="">All devices</option><option value="smartphone">Smartphone</option><option value="feature_phone">Feature phone</option>
          </Select>
          <Select label="Pledge status" value={pledgeFilter} onChange={(event) => setPledgeFilter(event.target.value)}>
            <option value="">All pledge statuses</option><option value="paid">Paid in full</option><option value="partial">Partial</option><option value="pending">Unpaid</option><option value="overdue">Overdue</option>
          </Select>
          <label className="flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">
            <input type="checkbox" checked={missingContactFilter} onChange={(event) => setMissingContactFilter(event.target.checked)} className="h-4 w-4 rounded accent-gold-500" />
            Missing contact ({missingContactCount})
          </label>
          <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>
          <Button variant="outline" size="sm" onClick={downloadTemplate}><Download className="h-3.5 w-3.5" /> CSV template</Button>
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}><Upload className="h-3.5 w-3.5" /> Import CSV</Button>
          <Button size="sm" onClick={() => setAddOpen(true)}><UserPlus className="h-3.5 w-3.5" /> Add guest</Button>
        </div>
      </div>

      {isLoading ? (
        <p className="py-6 text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="overflow-x-auto">
          <p className="pb-2 text-xs font-semibold text-slate-500">
            {visibleGuests.length} of {guests.length} guests
          </p>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                {columns.map((col) => (<th key={col.key} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-400">{col.label}</th>))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleGuests.map((g: any) => (
                <tr key={g.id} className={cn("transition hover:bg-slate-50", selectedGuests.has(g.id) && "bg-gold-50/50")}>
                  {columns.map((col) => (<td key={col.key} className="px-4 py-3">{col.render ? col.render(g) : g[col.key]}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
          {visibleGuests.length === 0 && <p className="py-8 text-center text-sm text-slate-400">No guests match the current filters.</p>}
        </div>
      )}

      <Modal isOpen={bulkActionOpen} onClose={() => setBulkActionOpen(false)} title="Confirm Bulk Action" size="md">
        <div className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-sm font-semibold text-slate-900">
              {bulkActionType === "send_invitation" && "Send Pledge Cards"}
              {bulkActionType === "generate_links" && "Generate Invitation Links"}
              {bulkActionType === "send_reminder" && "Send Reminder Messages"}
            </p>
            <p className="mt-1 text-xs text-slate-600">This action will be applied to <strong>{selectedGuests.size}</strong> selected guest(s).</p>
          </div>
          {bulkActionType === "send_reminder" && (
            <Select label="Reminder Channel" value={reminderChannel} onChange={(e) => setReminderChannel(e.target.value)}>
              <option value="sms">SMS</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="telegram">Telegram</option>
            </Select>
          )}
          {bulkActionType === "send_invitation" && (
            <Select label="Pledge card channel" value={pledgeChannel} onChange={(e) => setPledgeChannel(e.target.value)}>
              <option value="whatsapp">WhatsApp</option><option value="sms">SMS token</option><option value="email">Email</option><option value="telegram">Telegram</option>
            </Select>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setBulkActionOpen(false)}>Cancel</Button>
            <Button onClick={executeBulkAction} isLoading={sendInvitationsMutation.isPending || generateLinksMutation.isPending || sendReminderMutation.isPending}>Confirm</Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!editGuest} onClose={() => setEditGuest(null)} title={`Edit Guest — ${editGuest?.full_name ?? ""}`} size="md">
        {editGuest && <form onSubmit={handleUpdateGuest} className="space-y-4">
          <Input label="Full name" name="full_name" defaultValue={editGuest.full_name} required />
          <Input label="Phone" name="phone" defaultValue={editGuest.phone} required />
          <Input label="Email" name="email" type="email" defaultValue={editGuest.email ?? ""} />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Table" name="table_number" defaultValue={editGuest.table_number ?? ""} />
            <Select label="Category" name="guest_category" defaultValue={editGuest.guest_category ?? "Regular"}>
              <option value="VIP">VIP</option><option value="Regular">Regular</option><option value="Special Guest">Special Guest</option><option value="Staff">Staff</option>
            </Select>
          </div>
          <Select label="Contact method" name="contact_method" defaultValue={editGuest.contact_method ?? "whatsapp"}>
            <option value="whatsapp">WhatsApp</option><option value="sms">SMS</option><option value="email">Email</option><option value="telegram">Telegram</option>
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setEditGuest(null)}>Cancel</Button>
            <Button type="submit" isLoading={updateMutation.isPending}>Save</Button>
          </div>
        </form>}
      </Modal>

      <Modal isOpen={!!contactGuest} onClose={() => setContactGuest(null)} title={`Add contact — ${contactGuest?.full_name ?? ""}`} size="sm">
        {contactGuest && <form onSubmit={handleSaveContact} className="space-y-4">
          <Input label="Full name" value={contactGuest.full_name ?? ""} readOnly />
          <Input label="Phone" name="phone" type="tel" defaultValue={contactGuest.phone ?? ""} placeholder="+255700000000" autoFocus />
          <Input label="Email" name="email" type="email" defaultValue={contactGuest.email ?? ""} placeholder="name@example.com" />
          <p className="text-xs text-slate-500">Add a phone number or email address before sending invitations or gate codes.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setContactGuest(null)}>Cancel</Button>
            <Button type="submit" isLoading={contactMutation.isPending}>Save</Button>
          </div>
        </form>}
      </Modal>

      <Modal isOpen={addOpen} onClose={() => setAddOpen(false)} title="Add Guest" size="lg">
        <form onSubmit={handleAddGuest} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Input label="Full name *" name="full_name" required />
            <Input label="Phone *" name="phone" type="tel" placeholder="+255700000000" required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Email" name="email" type="email" />
            <Input label="WhatsApp phone" name="whatsapp_phone" type="tel" placeholder="Leave blank to use Phone" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Table number" name="table_number" />
            <Select label="Category" name="guest_category" defaultValue="Regular">
              <option value="VVIP">VVIP</option><option value="VIP">VIP</option><option value="Platinum">Platinum</option><option value="Gold">Gold</option><option value="Silver">Silver</option>
              <option value="Premium">Premium</option><option value="Regular">Regular</option><option value="Normal">Normal</option><option value="Family">Family</option><option value="Staff">Staff</option>
              <option value="Service Provider">Service Provider</option><option value="Special Guest">Special Guest</option><option value="Event Character">Event Character</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Select label="Device" name="device_type" defaultValue="smartphone">
              <option value="smartphone">Smartphone (QR code)</option>
              <option value="feature_phone">Feature phone (SMS link + OTP)</option>
            </Select>
            <Select label="Contact method" name="contact_method" defaultValue="whatsapp">
              <option value="whatsapp">WhatsApp</option><option value="sms">SMS</option><option value="email">Email</option><option value="telegram">Telegram</option>
            </Select>
          </div>
          <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <input type="checkbox" name="pledge_exempt" className="h-4 w-4 rounded accent-gold-500" />
            <div>
              <span className="text-sm font-semibold text-slate-900">Pledge Exempt</span>
              <p className="text-xs text-slate-500">Mark this guest as a special person (e.g., MC, Sponsor) who is not expected to contribute.</p>
            </div>
          </label>
          <label className="flex items-center gap-3">
            <input type="checkbox" name="plus_one_allowed" className="h-4 w-4 rounded accent-gold-500" />
            <span className="text-sm font-medium text-slate-700">Plus-one allowed (guest may bring a +1)</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={addMutation.isPending}>Add guest</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={importOpen} onClose={() => setImportOpen(false)} title="Import Guests from CSV" size="md">
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800">
            <FileUp className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <div>
              <p className="font-semibold">CSV format</p>
              <p className="mt-0.5 text-xs">Required column: <code>full_name</code>. Optional: phone, email, whatsapp_phone, device_type, table_number, guest_category, plus_one_allowed, contact_method. Guests without phone or email are imported with a warning.</p>
              <p className="mt-1 text-xs">Phones are normalised automatically: <code>785023234</code>, <code>0785023234</code>, <code>065023234</code> and <code>+255785023234</code> all become <code>255…</code>.</p>
            </div>
          </div>
          <input type="file" accept=".csv,text/csv" onChange={(e) => setCsvFile(e.target.files?.[0] ?? null)} className="block w-full cursor-pointer rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-gold-500 file:px-3 file:py-1.5 file:font-semibold file:text-navy-950" />
          {csvFile && <p className="text-xs text-slate-500">Selected: <span className="font-mono">{csvFile.name}</span> ({Math.round(csvFile.size / 1024)} KB)</p>}
          <div className="flex justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={downloadTemplate}><Download className="h-3.5 w-3.5" /> Download template</Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setImportOpen(false)}>Cancel</Button>
              <Button onClick={() => importMutation.mutate()} isLoading={importMutation.isPending} disabled={!csvFile}><Upload className="h-3.5 w-3.5" /> Import</Button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!importReport} onClose={() => setImportReport(null)} title="CSV import report" size="lg">
        {importReport && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: "Rows", value: importReport.total_rows ?? 0 },
                { label: "Imported", value: importReport.imported ?? 0 },
                { label: "Duplicates", value: importReport.duplicates ?? 0 },
                { label: "Invalid", value: importReport.invalid_rows ?? 0 },
                { label: "Failed", value: importReport.failed_rows ?? 0 },
                { label: "Missing contact", value: importReport.missing_contact ?? 0 },
              ].map((s) => (
                <div key={s.label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-medium uppercase text-slate-500">{s.label}</p>
                  <p className="mt-1 text-xl font-bold text-slate-900">{s.value}</p>
                </div>
              ))}
            </div>
            {(importReport.errors ?? []).length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
                    <th className="px-3 py-2">Row</th><th className="px-3 py-2">Field</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2">Raw data</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {importReport.errors.map((e: any, i: number) => (
                      <tr key={i} className="align-top">
                        <td className="px-3 py-2 font-mono">{e.row}</td>
                        <td className="px-3 py-2">{e.field ?? "—"}</td>
                        <td className="px-3 py-2 break-words text-rose-700">{e.message}</td>
                        <td className="px-3 py-2 break-all font-mono text-xs text-slate-500">{e.raw}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
                {(importReport.warnings ?? []).length > 0 ? "No failed rows." : "All rows imported successfully."}
              </p>
            )}
            {(importReport.warnings ?? []).length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-amber-800">
                  Missing contact ({importReport.missing_contact ?? importReport.warnings.length})
                </h3>
                <p className="text-xs text-slate-600">These guests were imported. Add their phone or email before sending invitations or gate codes.</p>
                <div className="overflow-x-auto rounded-lg border border-amber-200">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b border-amber-200 bg-amber-50 text-left text-xs uppercase text-amber-800">
                      <th className="px-3 py-2">Row</th><th className="px-3 py-2">Field</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2">Raw data</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {importReport.warnings.map((w: any, i: number) => (
                        <tr key={i} className="align-top">
                          <td className="px-3 py-2 font-mono">{w.row}</td>
                          <td className="px-3 py-2 break-words">{w.field ?? "—"}</td>
                          <td className="px-3 py-2 break-words text-amber-800">{w.message}</td>
                          <td className="px-3 py-2 break-words font-mono text-xs text-slate-500">{w.raw}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              {(importReport.errors ?? []).length > 0 && (
                <Button variant="outline" size="sm" onClick={() => {
                  const head = "row,field,reason,raw_data\n";
                  const lines = importReport.errors.map((e: any) => [e.row, e.field ?? "", e.message, e.raw].map((v: any) => `"${String(v).replace(/"/g, '""')}"`).join(","));
                  const blob = new Blob([head + lines.join("\n")], { type: "text/csv" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a"); a.href = url; a.download = `guest-import-errors-${eventId}.csv`; a.click(); URL.revokeObjectURL(url);
                }}><Download className="h-3.5 w-3.5" /> Download failed rows</Button>
              )}
              <Button size="sm" onClick={() => setImportReport(null)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  );
}

// ============================================================================
// EVENT STAFF TAB
// ============================================================================
function EventStaffTab({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<string>("");

  const { data: staffData, isLoading: staffLoading } = useQuery({
    queryKey: ["event-staff", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/staff`)).data.data,
  });

  const { data: availableData, isLoading: availLoading } = useQuery({
    queryKey: ["event-staff-available", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/staff/available`)).data.data,
  });

  const staff = staffData ?? [];
  const available = availableData ?? [];

  const assignMutation = useMutation({
    mutationFn: (userId: string) => api.post(`/events/${eventId}/staff`, { user_id: userId }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event-staff", eventId] }); setAssignOpen(false); setSelectedStaff(""); toast.success("Staff assigned"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed"),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => api.delete(`/events/${eventId}/staff/${userId}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["event-staff", eventId] }); toast.success("Staff removed"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });

  return (
    <Card title="Event Staff">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-slate-500">Assign account staff members to this event for scanning, hosting, or support roles.</p>
        <Button size="sm" onClick={() => setAssignOpen(true)}><Plus className="h-4 w-4" /> Assign staff</Button>
      </div>

      {staffLoading ? (
        <p className="text-sm text-slate-500">Loading staff…</p>
      ) : staff.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-400">No staff assigned yet</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                {["Name", "Email", "Role", "Assigned", "Actions"].map((h) => (<th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-400">{h}</th>))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((s: any) => (
                <tr key={s.id} className="transition hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{s.user_full_name}</td>
                  <td className="px-4 py-3 text-slate-500">{s.user_email}</td>
                  <td className="px-4 py-3"><Badge label={s.user_role} variant="blue" /></td>
                  <td className="px-4 py-3 text-xs text-slate-400">{formatDate(s.created_at)}</td>
                  <td className="px-4 py-3">
                    <button onClick={() => removeMutation.mutate(s.user_id)} className="rounded p-1 text-rose-600 hover:bg-rose-50" title="Remove"><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Staff" size="md">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Select an account staff member to assign to this event.</p>
          {availLoading ? (
            <p className="text-sm text-slate-500">Loading available staff…</p>
          ) : (
            <Select label="Staff member" value={selectedStaff} onChange={(e) => setSelectedStaff(e.target.value)}>
              <option value="">Select staff member</option>
              {available.map((u: any) => <option key={u.id} value={u.id}>{u.full_name} ({ROLE_LABELS[u.role] ?? u.role})</option>)}
            </Select>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAssignOpen(false)}>Cancel</Button>
            <Button onClick={() => { if (selectedStaff) assignMutation.mutate(selectedStaff); }} isLoading={assignMutation.isPending}>Assign</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}