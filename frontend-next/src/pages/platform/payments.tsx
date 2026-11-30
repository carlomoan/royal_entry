"use client";

import { useQuery } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import api from "@/lib/api";
import { Card, Badge } from "@/components/ui";
import { DataTable, type ColumnDef, type FilterOption } from "@/components/ui/DataTable";
import { formatTZS, formatDate } from "@/lib/utils";

export default function PlatformPaymentsPage() {
  const { data: payments = [], isLoading } = useQuery({
    queryKey: ["platform-payments"],
    queryFn: async () => (await api.get("/payments")).data.data,
  });

  const columns: ColumnDef<any>[] = [
    { key: "payment_type", label: "Type", sortable: true, render: (p) => <span className="text-slate-700">{p.payment_type}</span> },
    { key: "amount_tsh", label: "Amount", sortable: true, render: (p) => <span className="font-semibold text-slate-900">{formatTZS(p.amount_tsh)}</span> },
    { key: "payment_method", label: "Method", sortable: true, render: (p) => <span className="text-slate-500">{p.payment_method}</span> },
    { key: "payer_phone", label: "Payer", render: (p) => <span className="text-slate-500">{p.payer_phone ?? "—"}</span> },
    { key: "status", label: "Status", sortable: true, render: (p) => <Badge label={p.status} /> },
    { key: "created_at", label: "Date", sortable: true, render: (p) => <span className="text-xs text-slate-500">{formatDate(p.created_at)}</span> },
  ];

  const filters: FilterOption[] = [
    {
      key: "status",
      label: "Status",
      options: ["completed", "pending", "failed", "cancelled"].map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1) })),
    },
    {
      key: "payment_method",
      label: "Method",
      options: Array.from(new Set(payments.map((p: any) => p.payment_method).filter(Boolean))).map((m: any) => ({ value: String(m), label: String(m) })),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Platform Payments</h1>
        <p className="text-sm text-slate-500">All M-Pesa and card transactions</p>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : payments.length === 0 ? (
        <Card><div className="py-12 text-center"><CreditCard className="mx-auto mb-3 h-10 w-10 text-slate-200" /><p className="font-medium text-slate-600">No payments yet</p></div></Card>
      ) : (
        <Card title="Transactions">
          <DataTable
            data={payments}
            columns={columns}
            searchPlaceholder="Search payments..."
            searchFields={["payment_type", "payment_method", "payer_phone", "status"]}
            filters={filters}
            sortField="created_at"
            sortDir="desc"
            showCheckboxes={false}
            emptyMessage="No payments match the current filters"
          />
        </Card>
      )}
    </div>
  );
}
