"use client";
import { useQuery } from "@tanstack/react-query";
import { FileText, CheckCircle, XCircle, Clock, RefreshCw } from "lucide-react";
import api from "@/lib/api";
import { Card, Badge } from "@/components/ui";
import { DataTable, type ColumnDef, type FilterOption } from "@/components/ui/DataTable";

export default function DeliveryLogsPage() {
  const { data: logs = [], isLoading, isError, refetch } = useQuery<any[]>({
    queryKey: ["message-logs"],
    queryFn: async () => {
      const response = await api.get("/message-logs?per_page=100");
      const rows = response.data?.data;
      return Array.isArray(rows) ? rows : [];
    },
  });

  const columns: ColumnDef<any>[] = [
    {
      key: "event_id", label: "Event", sortable: true,
      render: (log) => <span className="font-medium text-slate-900">{log.event_id?.slice(0, 8) ?? log.campaign_id?.slice(0, 8) ?? "—"}</span>,
    },
    {
      key: "recipient_name", label: "Recipient", sortable: true,
      render: (log) => <span className="text-slate-500">{log.recipient_name ?? log.recipient_id?.slice(0, 8) ?? "—"}</span>,
    },
    { key: "channel", label: "Channel", sortable: true, render: (log) => <Badge label={log.channel} variant="blue" /> },
    {
      key: "status", label: "Status", sortable: true,
      render: (log) => (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
          log.status === "sent" ? "bg-emerald-50 text-emerald-600" :
          log.status === "failed" ? "bg-rose-50 text-rose-600" :
          "bg-amber-50 text-amber-600"
        }`}>
          {log.status === "sent" ? <CheckCircle className="h-3 w-3" /> :
           log.status === "failed" ? <XCircle className="h-3 w-3" /> :
           <Clock className="h-3 w-3" />}
          {log.status}
        </span>
      ),
    },
    { key: "retry_count", label: "Retry", sortable: true, render: (log) => <span className="text-slate-500">{log.retry_count ?? 0}</span> },
    { key: "created_at", label: "Time", sortable: true, render: (log) => <span className="text-slate-400 text-xs">{new Date(log.created_at).toLocaleString()}</span> },
  ];

  const filters: FilterOption[] = [
    {
      key: "channel", label: "Channel",
      options: Array.from(new Set(logs.map((l: any) => l.channel).filter(Boolean))).map((c: any) => ({ value: String(c), label: String(c) })),
    },
    {
      key: "status", label: "Status",
      options: Array.from(new Set(logs.map((l: any) => l.status).filter(Boolean))).map((s: any) => ({ value: String(s), label: String(s) })),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
        <h1 className="text-2xl font-bold text-slate-900">Delivery Logs</h1>
        <p className="text-sm text-slate-500">Message delivery attempts · {logs.length} records loaded</p>
        </div>
        <button onClick={() => refetch()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>

      {isError && <Card><p className="text-sm text-rose-700">Delivery logs could not be loaded. Retry or check audit permissions.</p></Card>}

      <Card title="Message Deliveries">
        {isLoading ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : logs.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">No delivery logs yet</p>
        ) : (
          <DataTable
            data={logs}
            columns={columns}
            searchPlaceholder="Search logs by recipient, event, channel, or status..."
            searchFields={["recipient_name", "event_id", "campaign_id", "channel", "status"]}
            filters={filters}
            sortField="created_at"
            sortDir="desc"
            showCheckboxes={false}
            emptyMessage="No delivery logs match the current filters"
          />
        )}
      </Card>
    </div>
  );
}
