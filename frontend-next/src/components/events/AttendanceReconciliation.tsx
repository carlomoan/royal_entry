"use client";
// Attendance verification, paper-list reconciliation, walk-ins, gate headcounts and closure.
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, FileCheck2, Lock, Plus,
  ScanLine, Snowflake, Undo2, Upload, Users,
} from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { Badge, Button, Card, Input, Select, Textarea } from "@/components/ui";
import { formatDate } from "@/lib/utils";

type AttendanceReport = {
  verified: number;
  reconciled: number;
  walk_ins: number;
  by_source: { source: string; trust_level: string; count: number }[];
  headcounts: {
    gate: string; headcount: number; scans: number; gap: number; flagged: boolean;
  }[];
  frozen: boolean;
};

type ImportBatch = {
  id: string;
  source: string;
  total_rows: number;
  matched: number;
  unmatched: number;
  created_by_name: string | null;
  undone_at: string | null;
  created_at: string;
};

type UnmatchedRow = {
  id: string;
  batch_id: string;
  raw_name: string | null;
  raw_phone: string | null;
  raw_code: string | null;
  reason: string | null;
  source: string | null;
};

type WalkIn = {
  id: string;
  full_name: string;
  phone: string | null;
  reason: string | null;
  gate: string | null;
  created_at: string;
};

type Closure = {
  signoff_name: string;
  note: string | null;
  verified_count: number;
  reconciled_count: number;
  closed_at: string;
} | null;

type Guest = { id: string; full_name: string; phone?: string | null; code?: string | null };
type ImportRow = { full_name?: string; phone?: string; code?: string };

function errorMessage(error: any, fallback: string): string {
  return error?.response?.data?.error?.message ?? error?.response?.data?.message ?? fallback;
}

function successMessage(payload: any, fallback: string): string {
  return payload?.message ?? payload?.data?.message ?? fallback;
}

function listFrom(payload: any): any[] {
  const data = payload?.data ?? payload;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function parseRows(text: string): ImportRow[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line, index) => !(index === 0 && /^(name|full[_ ]?name)\s*(,|$)/i.test(line)))
    .map((line) => {
      const [name, phone, code] = line.split(",").map((part) => part.trim());
      return {
        ...(name ? { full_name: name } : {}),
        ...(phone ? { phone } : {}),
        ...(code ? { code } : {}),
      };
    })
    .filter((row) => Object.keys(row).length > 0);
}

function trustBadgeClass(level: string): string {
  if (level === "verified") return "bg-emerald-100 text-emerald-700";
  if (level === "reconciled") return "bg-amber-100 text-amber-700";
  return "bg-rose-100 text-rose-700";
}

function StatBox({
  label, value, icon: Icon, tone,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  tone: "navy" | "emerald" | "amber" | "rose";
}) {
  const tones = {
    navy: "bg-navy-50 text-navy-900",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    rose: "bg-rose-50 text-rose-700",
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
          <p className="mt-1 break-words text-2xl font-extrabold text-slate-900">{value}</p>
        </div>
        <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg ${tones[tone]}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </div>
  );
}

export default function AttendanceReconciliation({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const [importText, setImportText] = useState("");
  const [importSource, setImportSource] = useState("paper_list");
  const [importResult, setImportResult] = useState<{ batch_id?: string; matched?: number; unmatched?: number } | null>(null);
  const [guestFor, setGuestFor] = useState<Record<string, string>>({});
  const [walkIn, setWalkIn] = useState({ full_name: "", phone: "", reason: "", gate: "" });
  const [headcount, setHeadcount] = useState({ gate: "", count: "" });
  const [closureForm, setClosureForm] = useState({ signoff_name: "", note: "" });

  const invalidateAttendance = () => {
    ["attendance-report", "attendance-imports", "attendance-unmatched", "walk-ins", "attendance-closure"].forEach(
      (key) => qc.invalidateQueries({ queryKey: [key, eventId] })
    );
  };

  const { data: report, isLoading: reportLoading } = useQuery<AttendanceReport>({
    queryKey: ["attendance-report", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/attendance/report`)).data.data,
    enabled: !!eventId,
  });
  const { data: imports = [], isLoading: importsLoading } = useQuery<ImportBatch[]>({
    queryKey: ["attendance-imports", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/attendance/imports`)).data) as ImportBatch[],
    enabled: !!eventId,
  });
  const { data: unmatched = [], isLoading: unmatchedLoading } = useQuery<UnmatchedRow[]>({
    queryKey: ["attendance-unmatched", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/attendance/unmatched`)).data) as UnmatchedRow[],
    enabled: !!eventId,
  });
  const { data: closure } = useQuery<Closure>({
    queryKey: ["attendance-closure", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/attendance/closure`)).data.data ?? null,
    enabled: !!eventId,
  });
  const { data: walkIns = [], isLoading: walkInsLoading } = useQuery<WalkIn[]>({
    queryKey: ["walk-ins", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/walk-ins`)).data) as WalkIn[],
    enabled: !!eventId,
  });
  const { data: guests = [] } = useQuery<Guest[]>({
    queryKey: ["attendance-guests", eventId],
    queryFn: async () => listFrom((await api.get(`/events/${eventId}/guests?per_page=500`)).data) as Guest[],
    enabled: !!eventId,
  });

  const importMutation = useMutation({
    mutationFn: (rows: ImportRow[]) =>
      api.post(`/events/${eventId}/attendance/import`, { rows, source: importSource }),
    onSuccess: (res) => {
      invalidateAttendance();
      setImportResult(res.data?.data ?? null);
      setImportText("");
      toast.success(successMessage(res.data, "Attendance imported"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to import attendance")),
  });

  const undoMutation = useMutation({
    mutationFn: (batchId: string) => api.post(`/events/${eventId}/attendance/imports/${batchId}/undo`),
    onSuccess: (res) => {
      invalidateAttendance();
      toast.success(successMessage(res.data, "Import batch undone"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to undo import batch")),
  });

  const resolveMutation = useMutation({
    mutationFn: ({ rowId, guestId }: { rowId: string; guestId: string }) =>
      api.post(`/events/${eventId}/attendance/unmatched/${rowId}/resolve`, { guest_id: guestId }),
    onSuccess: (res) => {
      invalidateAttendance();
      toast.success(successMessage(res.data, "Unmatched row resolved"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to resolve unmatched row")),
  });

  const walkInMutation = useMutation({
    mutationFn: (payload: { full_name: string; phone?: string; reason?: string; gate?: string }) =>
      api.post(`/events/${eventId}/walk-ins`, payload),
    onSuccess: (res) => {
      invalidateAttendance();
      setWalkIn({ full_name: "", phone: "", reason: "", gate: "" });
      toast.success(successMessage(res.data, "Walk-in recorded"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to record walk-in")),
  });

  const headcountMutation = useMutation({
    mutationFn: (payload: { gate: string; count: number }) => api.post(`/events/${eventId}/headcounts`, payload),
    onSuccess: (res) => {
      invalidateAttendance();
      setHeadcount({ gate: "", count: "" });
      toast.success(successMessage(res.data, "Headcount saved"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to save headcount")),
  });

  const closeMutation = useMutation({
    mutationFn: (payload: { signoff_name: string; note?: string }) =>
      api.post(`/events/${eventId}/attendance/close`, payload),
    onSuccess: (res) => {
      invalidateAttendance();
      toast.success(successMessage(res.data, "Attendance closed and frozen"));
    },
    onError: (error: any) => toast.error(errorMessage(error, "Failed to close attendance")),
  });

  const frozen = !!report?.frozen;
  const bySource = report?.by_source ?? [];
  const headcounts = report?.headcounts ?? [];

  const handleImport = (event: FormEvent) => {
    event.preventDefault();
    const rows = parseRows(importText);
    if (!rows.length) {
      toast.error("Paste at least one attendance row");
      return;
    }
    importMutation.mutate(rows);
  };

  const handleWalkIn = (event: FormEvent) => {
    event.preventDefault();
    if (!walkIn.full_name.trim()) {
      toast.error("Walk-in name is required");
      return;
    }
    walkInMutation.mutate({
      full_name: walkIn.full_name.trim(),
      ...(walkIn.phone.trim() ? { phone: walkIn.phone.trim() } : {}),
      ...(walkIn.reason.trim() ? { reason: walkIn.reason.trim() } : {}),
      ...(walkIn.gate.trim() ? { gate: walkIn.gate.trim() } : {}),
    });
  };

  const handleHeadcount = (event: FormEvent) => {
    event.preventDefault();
    const count = Number(headcount.count);
    if (!headcount.gate.trim() || !Number.isFinite(count) || count < 0) {
      toast.error("Enter a gate and a valid headcount");
      return;
    }
    headcountMutation.mutate({ gate: headcount.gate.trim(), count });
  };

  const handleClose = (event: FormEvent) => {
    event.preventDefault();
    if (!closureForm.signoff_name.trim()) {
      toast.error("Sign-off name is required");
      return;
    }
    if (!window.confirm("Close and freeze attendance for this event? This cannot be undone.")) return;
    closeMutation.mutate({
      signoff_name: closureForm.signoff_name.trim(),
      ...(closureForm.note.trim() ? { note: closureForm.note.trim() } : {}),
    });
  };

  return (
    <div className="space-y-6">
      <Card
        title="Attendance summary"
        action={<Badge label={frozen ? "Frozen" : "Open"} variant={frozen ? "rose" : "green"} />}
      >
        {reportLoading ? (
          <p className="text-sm text-slate-500">Loading attendance report…</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatBox label="Verified attendance" value={report?.verified ?? 0} icon={CheckCircle2} tone="emerald" />
              <StatBox label="Reconciled attendance" value={report?.reconciled ?? 0} icon={ClipboardCheck} tone="amber" />
              <StatBox label="Walk-ins" value={report?.walk_ins ?? 0} icon={Users} tone="navy" />
              <StatBox label="Status" value={frozen ? "Frozen" : "Open"} icon={frozen ? Lock : Snowflake} tone={frozen ? "rose" : "navy"} />
            </div>

            <div className="mt-6">
              <h4 className="mb-2 text-sm font-semibold text-slate-700">By source</h4>
              <div className="overflow-x-auto rounded-lg border border-slate-100">
                <table className="w-full min-w-[420px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Source</th>
                      <th className="px-3 py-2">Trust level</th>
                      <th className="px-3 py-2 text-right">Count</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bySource.length === 0 ? (
                      <tr><td colSpan={3} className="px-3 py-4 text-center text-slate-400">No source data yet</td></tr>
                    ) : bySource.map((row, index) => (
                      <tr key={`${row.source}-${index}`} className="border-t border-slate-100">
                        <td className="break-words px-3 py-2 font-medium text-slate-800">{row.source}</td>
                        <td className="px-3 py-2">
                          <Badge label={row.trust_level || "unverified"} className={trustBadgeClass(row.trust_level)} />
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-slate-900">{row.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </Card>

      <Card title="Bulk attendance import">
        <form onSubmit={handleImport} className="space-y-4">
          <Textarea
            label="Attendance rows"
            rows={6}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
            placeholder={"Name, Phone, Code\nJuma Ali, 0712345678, GUEST-12\nAsha Mwangi"}
          />
          <p className="text-xs text-slate-400">One row per line: Name, Phone, Code — or just a Name.</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="sm:w-64">
              <Select
                label="Source"
                value={importSource}
                onChange={(event) => setImportSource(event.target.value)}
              >
                <option value="paper_list">Paper list</option>
                <option value="bulk_import">Bulk import</option>
              </Select>
            </div>
            <Button type="submit" isLoading={importMutation.isPending} disabled={frozen}>
              <Upload className="h-4 w-4" /> Import
            </Button>
          </div>
        </form>
        {importResult && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <span className="break-words font-semibold text-slate-700">
              {importResult.batch_id ? `Batch ${importResult.batch_id}: ` : "Import complete: "}
            </span>
            <Badge label={`${importResult.matched ?? 0} matched`} variant="green" />
            <Badge label={`${importResult.unmatched ?? 0} unmatched`} variant="rose" />
          </div>
        )}
      </Card>

      <Card title="Import batches">
        {importsLoading ? (
          <p className="text-sm text-slate-500">Loading import batches…</p>
        ) : imports.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">No attendance imports yet</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-100">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Rows</th>
                  <th className="px-3 py-2">Matched</th>
                  <th className="px-3 py-2">Unmatched</th>
                  <th className="px-3 py-2">Imported by</th>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {imports.map((batch) => (
                  <tr key={batch.id} className="border-t border-slate-100">
                    <td className="break-words px-3 py-2 font-medium text-slate-800">{batch.source}</td>
                    <td className="px-3 py-2">{batch.total_rows}</td>
                    <td className="px-3 py-2 text-emerald-700">{batch.matched}</td>
                    <td className="px-3 py-2 text-rose-700">{batch.unmatched}</td>
                    <td className="break-words px-3 py-2 text-slate-600">{batch.created_by_name || "—"}</td>
                    <td className="break-words px-3 py-2 text-slate-500">{formatDate(batch.created_at)}</td>
                    <td className="px-3 py-2">
                      <Badge label={batch.undone_at ? "Undone" : "Active"} variant={batch.undone_at ? "rose" : "green"} />
                    </td>
                    <td className="px-3 py-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!!batch.undone_at || frozen || undoMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`Undo import batch ${batch.id}? Its reconciled attendance will be removed.`)) {
                            undoMutation.mutate(batch.id);
                          }
                        }}
                      >
                        <Undo2 className="h-4 w-4" /> Undo
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Unmatched queue">
        {unmatchedLoading ? (
          <p className="text-sm text-slate-500">Loading unmatched rows…</p>
        ) : unmatched.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">No unmatched rows</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-100">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Raw name</th>
                  <th className="px-3 py-2">Raw phone</th>
                  <th className="px-3 py-2">Raw code</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Match to guest</th>
                  <th className="px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {unmatched.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="break-words px-3 py-2 font-medium text-slate-800">{row.raw_name || "—"}</td>
                    <td className="break-words px-3 py-2 text-slate-600">{row.raw_phone || "—"}</td>
                    <td className="break-words px-3 py-2 text-slate-600">{row.raw_code || "—"}</td>
                    <td className="break-words px-3 py-2 text-rose-700">{row.reason || "—"}</td>
                    <td className="break-words px-3 py-2 text-slate-500">{row.source || "—"}</td>
                    <td className="px-3 py-2">
                      <Select
                        aria-label={`Match ${row.raw_name || row.id} to a guest`}
                        value={guestFor[row.id] ?? ""}
                        onChange={(event) => setGuestFor((current) => ({ ...current, [row.id]: event.target.value }))}
                        className="min-w-[180px]"
                      >
                        <option value="">Select guest…</option>
                        {guests.map((guest) => (
                          <option key={guest.id} value={guest.id}>
                            {guest.full_name}{guest.phone ? ` — ${guest.phone}` : ""}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-3 py-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!guestFor[row.id] || resolveMutation.isPending}
                        isLoading={resolveMutation.isPending && resolveMutation.variables?.rowId === row.id}
                        onClick={() => {
                          const guestId = guestFor[row.id];
                          if (guestId) resolveMutation.mutate({ rowId: row.id, guestId });
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4" /> Resolve
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Walk-ins">
        <form onSubmit={handleWalkIn} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Full name"
            value={walkIn.full_name}
            onChange={(event) => setWalkIn({ ...walkIn, full_name: event.target.value })}
            placeholder="Guest name"
          />
          <Input
            label="Phone"
            value={walkIn.phone}
            onChange={(event) => setWalkIn({ ...walkIn, phone: event.target.value })}
            placeholder="Optional"
          />
          <Input
            label="Reason"
            value={walkIn.reason}
            onChange={(event) => setWalkIn({ ...walkIn, reason: event.target.value })}
            placeholder="Optional"
          />
          <Input
            label="Gate"
            value={walkIn.gate}
            onChange={(event) => setWalkIn({ ...walkIn, gate: event.target.value })}
            placeholder="Optional"
          />
          <div className="sm:col-span-2">
            <Button type="submit" isLoading={walkInMutation.isPending} disabled={frozen}>
              <Plus className="h-4 w-4" /> Add walk-in
            </Button>
          </div>
        </form>

        <div className="mt-5">
          <h4 className="mb-2 text-sm font-semibold text-slate-700">Recorded walk-ins</h4>
          {walkInsLoading ? (
            <p className="text-sm text-slate-500">Loading walk-ins…</p>
          ) : walkIns.length === 0 ? (
            <p className="py-3 text-center text-sm text-slate-400">No walk-ins recorded</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-100">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Phone</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2">Gate</th>
                    <th className="px-3 py-2">When</th>
                  </tr>
                </thead>
                <tbody>
                  {walkIns.map((entry) => (
                    <tr key={entry.id} className="border-t border-slate-100">
                      <td className="break-words px-3 py-2 font-medium text-slate-800">{entry.full_name}</td>
                      <td className="break-words px-3 py-2 text-slate-600">{entry.phone || "—"}</td>
                      <td className="break-words px-3 py-2 text-slate-600">{entry.reason || "—"}</td>
                      <td className="break-words px-3 py-2 text-slate-600">{entry.gate || "—"}</td>
                      <td className="break-words px-3 py-2 text-slate-500">{formatDate(entry.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <Card title="Gate headcounts">
        <form onSubmit={handleHeadcount} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="sm:w-64">
            <Input
              label="Gate"
              value={headcount.gate}
              onChange={(event) => setHeadcount({ ...headcount, gate: event.target.value })}
              placeholder="e.g. Main gate"
            />
          </div>
          <div className="sm:w-40">
            <Input
              label="Count"
              type="number"
              min={0}
              value={headcount.count}
              onChange={(event) => setHeadcount({ ...headcount, count: event.target.value })}
              placeholder="0"
            />
          </div>
          <Button type="submit" isLoading={headcountMutation.isPending} disabled={frozen}>
            <ScanLine className="h-4 w-4" /> Save headcount
          </Button>
        </form>

        <div className="mt-5 overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Gate</th>
                <th className="px-3 py-2">Headcount</th>
                <th className="px-3 py-2">Scans</th>
                <th className="px-3 py-2">Gap</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {headcounts.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-400">No headcounts recorded</td></tr>
              ) : headcounts.map((row, index) => (
                <tr key={`${row.gate}-${index}`} className={`border-t border-slate-100 ${row.flagged ? "bg-rose-50" : ""}`}>
                  <td className="break-words px-3 py-2 font-medium text-slate-800">{row.gate}</td>
                  <td className="px-3 py-2">{row.headcount}</td>
                  <td className="px-3 py-2">{row.scans}</td>
                  <td className={`px-3 py-2 font-semibold ${row.flagged ? "text-rose-700" : "text-slate-600"}`}>{row.gap}</td>
                  <td className="px-3 py-2">
                    {row.flagged ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                        <AlertTriangle className="h-3 w-3" /> Flagged
                      </span>
                    ) : (
                      <Badge label="OK" variant="green" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Close event">
        {frozen ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-700">
              <Lock className="h-4 w-4" /> Attendance is closed and frozen
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Signed off by</p>
                <p className="mt-1 break-words text-sm font-medium text-slate-800">{closure?.signoff_name || "—"}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Closed at</p>
                <p className="mt-1 break-words text-sm font-medium text-slate-800">{formatDate(closure?.closed_at)}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Verified</p>
                <p className="mt-1 text-sm font-medium text-slate-800">{closure?.verified_count ?? report?.verified ?? 0}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Reconciled</p>
                <p className="mt-1 text-sm font-medium text-slate-800">{closure?.reconciled_count ?? report?.reconciled ?? 0}</p>
              </div>
            </div>
            {closure?.note && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Note</p>
                <p className="mt-1 break-words text-sm text-slate-700">{closure.note}</p>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleClose} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Sign-off name"
                value={closureForm.signoff_name}
                onChange={(event) => setClosureForm({ ...closureForm, signoff_name: event.target.value })}
                placeholder="Full name"
              />
              <Textarea
                label="Note (optional)"
                rows={2}
                value={closureForm.note}
                onChange={(event) => setClosureForm({ ...closureForm, note: event.target.value })}
                placeholder="Closing remarks"
              />
            </div>
            <Button type="submit" variant="secondary" isLoading={closeMutation.isPending}>
              <FileCheck2 className="h-4 w-4" /> Close &amp; freeze attendance
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
