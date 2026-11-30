"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Package, Plus, Edit2, Trash2, Check, Settings2 } from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { Card, Badge, Button, Modal, Input, Select } from "@/components/ui";
import { formatTZS } from "@/lib/utils";
import { cn } from "@/lib/utils";

type CatalogFeature = {
  key: string;
  label: string;
  category: string;
  description?: string | null;
  is_active: boolean;
};

// Fallback only when the catalog endpoint is unavailable.
const FEATURES: CatalogFeature[] = [
  { key: "events", label: "Events", category: "core", is_active: true },
  { key: "guests", label: "Guests", category: "core", is_active: true },
  { key: "invitations", label: "Invitations", category: "core", is_active: true },
  { key: "scanner", label: "Scanner", category: "core", is_active: true },
  { key: "michango", label: "Michango", category: "core", is_active: true },
  { key: "broadcast", label: "Broadcast", category: "core", is_active: true },
  { key: "payments", label: "Payments", category: "core", is_active: true },
  { key: "reports", label: "Reports", category: "core", is_active: true },
  { key: "audit", label: "Audit", category: "core", is_active: true },
  { key: "team", label: "Team", category: "core", is_active: true },
  { key: "settings", label: "Settings", category: "core", is_active: true },
  { key: "cards", label: "Cards", category: "core", is_active: true },
  { key: "webhooks", label: "Webhooks", category: "core", is_active: true },
  { key: "api", label: "API", category: "core", is_active: true },
];

const CATEGORIES = [
  "core", "messaging", "cards", "events", "corporate", "ticketing",
  "gate", "viewer", "transport", "platform", "offline", "general",
];

function groupByCategory(features: CatalogFeature[]) {
  const groups = new Map<string, CatalogFeature[]>();
  features.forEach((f) => {
    const category = f.category || "general";
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category)!.push(f);
  });
  return Array.from(groups, ([category, items]) => ({ category, features: items }));
}

// Sensible defaults for a brand-new plan: every active catalog feature enabled.
function defaultFeatures(catalog: CatalogFeature[]): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  catalog.forEach((f) => { if (f.is_active !== false) map[f.key] = true; });
  return map;
}

// Merge a plan's stored features (JSON object of booleans) over the catalog defaults.
function featuresFromPlan(features: Record<string, boolean> | undefined, catalog: CatalogFeature[]): Record<string, boolean> {
  const base = defaultFeatures(catalog);
  if (features) {
    Object.entries(features).forEach(([k, v]) => { if (k in base) base[k] = v; });
  }
  return base;
}

const responseMessage = (res: any, fallback: string) =>
  res?.data?.message ?? res?.data?.data?.message ?? fallback;

const errorMessage = (e: any, fallback: string) =>
  e?.response?.data?.error?.message ?? e?.response?.data?.message ?? e?.message ?? fallback;

type FeatureForm = { key: string; label: string; category: string; description: string; is_active: boolean };
type FeaturePayload = Omit<FeatureForm, "description"> & { description?: string };
const emptyFeatureForm = (): FeatureForm => ({ key: "", label: "", category: "core", description: "", is_active: true });

export default function PackagesPage() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editPlan, setEditPlan] = useState<any | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [features, setFeatures] = useState<Record<string, boolean>>(() => defaultFeatures(FEATURES));

  const [catalogOpen, setCatalogOpen] = useState(false);
  const [featureForm, setFeatureForm] = useState<FeatureForm>(emptyFeatureForm);
  const [editingFeature, setEditingFeature] = useState<string | null>(null);
  const [deleteFeatureKey, setDeleteFeatureKey] = useState<string | null>(null);

  const { data: plans = [], isLoading } = useQuery({
    queryKey: ["platform-plans"],
    queryFn: async () => (await api.get("/platform/plans")).data.data,
  });

  const { data: catalogData, isLoading: catalogLoading } = useQuery({
    queryKey: ["platform-features"],
    queryFn: async () => (await api.get("/platform/features")).data.data,
  });

  const catalog = useMemo<CatalogFeature[]>(
    () => (Array.isArray(catalogData) ? catalogData : FEATURES),
    [catalogData]
  );
  const activeFeatures = useMemo(() => catalog.filter((f) => f.is_active !== false), [catalog]);
  const categoryOptions = useMemo(
    () => Array.from(new Set([...CATEGORIES, ...catalog.map((f) => f.category || "general")])),
    [catalog]
  );

  // Keep the picker state aligned with the catalog when no form is open.
  useEffect(() => {
    if (!createOpen && !editPlan) setFeatures(defaultFeatures(catalog));
  }, [catalog, createOpen, editPlan]);

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.post("/platform/plans", payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform-plans"] }); setCreateOpen(false); toast.success("Plan created"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed"),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) => api.put(`/platform/plans/${id}`, payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform-plans"] }); setEditPlan(null); toast.success("Plan updated"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/platform/plans/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform-plans"] }); setDeleteConfirm(null); toast.success("Plan deleted"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? e?.message ?? "Failed"),
  });

  const featureSaveMutation = useMutation({
    mutationFn: ({ key, payload, isEdit }: { key: string | null; payload: FeaturePayload; isEdit: boolean }) =>
      isEdit
        ? api.put(`/platform/features/${encodeURIComponent(key ?? "")}`, payload)
        : api.post("/platform/features", payload),
    onSuccess: (res, { isEdit }) => {
      qc.invalidateQueries({ queryKey: ["platform-features"] });
      toast.success(responseMessage(res, isEdit ? "Feature updated" : "Feature added"));
      setFeatureForm(emptyFeatureForm());
      setEditingFeature(null);
    },
    onError: (e: any) => toast.error(errorMessage(e, "Failed to save feature")),
  });

  const featureDeleteMutation = useMutation({
    mutationFn: ({ key }: { key: string }) => api.delete(`/platform/features/${encodeURIComponent(key)}`),
    onSuccess: (res, { key }) => {
      qc.invalidateQueries({ queryKey: ["platform-features"] });
      toast.success(responseMessage(res, "Feature deleted"));
      setDeleteFeatureKey(null);
      if (editingFeature === key) { setEditingFeature(null); setFeatureForm(emptyFeatureForm()); }
    },
    onError: (e: any) => toast.error(errorMessage(e, "Failed to delete feature")),
  });

  const toggleFeature = (key: string) => {
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleFeatureSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const key = featureForm.key.trim().toLowerCase().replace(/\s+/g, "-");
    if (!key || !featureForm.label.trim()) { toast.error("Key and label are required"); return; }
    featureSaveMutation.mutate({
      key: editingFeature,
      isEdit: !!editingFeature,
      payload: {
        key,
        label: featureForm.label.trim(),
        category: featureForm.category.trim() || "general",
        description: featureForm.description.trim() || undefined,
        is_active: featureForm.is_active,
      },
    });
  };

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    createMutation.mutate({
      code: (f.elements.namedItem("code") as HTMLInputElement).value.trim().toLowerCase().replace(/\s+/g, "_"),
      name: (f.elements.namedItem("name") as HTMLInputElement).value,
      description: (f.elements.namedItem("description") as HTMLInputElement).value || undefined,
      price_tsh: parseInt((f.elements.namedItem("price_tsh") as HTMLInputElement).value, 10),
      billing_interval: (f.elements.namedItem("billing_interval") as HTMLSelectElement).value,
      max_users: (f.elements.namedItem("max_users") as HTMLInputElement).value ? parseInt((f.elements.namedItem("max_users") as HTMLInputElement).value, 10) : null,
      max_events: (f.elements.namedItem("max_events") as HTMLInputElement).value ? parseInt((f.elements.namedItem("max_events") as HTMLInputElement).value, 10) : null,
      max_guests: (f.elements.namedItem("max_guests") as HTMLInputElement).value ? parseInt((f.elements.namedItem("max_guests") as HTMLInputElement).value, 10) : null,
      features,
    });
  };

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editPlan) return;
    const f = e.currentTarget;
    const payload: any = {
      features,
      max_users: (f.elements.namedItem("max_users") as HTMLInputElement).value ? parseInt((f.elements.namedItem("max_users") as HTMLInputElement).value, 10) : null,
      max_events: (f.elements.namedItem("max_events") as HTMLInputElement).value ? parseInt((f.elements.namedItem("max_events") as HTMLInputElement).value, 10) : null,
      max_guests: (f.elements.namedItem("max_guests") as HTMLInputElement).value ? parseInt((f.elements.namedItem("max_guests") as HTMLInputElement).value, 10) : null,
    };
    const name = (f.elements.namedItem("name") as HTMLInputElement).value;
    const desc = (f.elements.namedItem("description") as HTMLInputElement).value;
    const price = (f.elements.namedItem("price_tsh") as HTMLInputElement).value;
    const interval = (f.elements.namedItem("billing_interval") as HTMLSelectElement).value;
    if (name) payload.name = name;
    if (desc) payload.description = desc;
    if (price) payload.price_tsh = parseInt(price, 10);
    if (interval) payload.billing_interval = interval;
    updateMutation.mutate({ id: editPlan.id, payload });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Packages</h1>
          <p className="text-sm text-slate-500">Service plans, feature limits &amp; access assignment</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={() => setCatalogOpen(true)}><Settings2 className="h-4 w-4" /> Manage feature catalog</Button>
          <Button onClick={() => { setFeatures(defaultFeatures(catalog)); setCreateOpen(true); }}><Plus className="h-4 w-4" /> Create plan</Button>
        </div>
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : plans.length === 0 ? (
        <Card><div className="py-12 text-center"><Package className="mx-auto mb-3 h-10 w-10 text-slate-200" /><p className="font-medium text-slate-600">No plans configured</p></div></Card>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan: any) => {
            const planFeatures = featuresFromPlan(plan.features, catalog);
            return (
              <div key={plan.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <p className="break-words font-bold text-slate-900">{plan.name}</p>
                  <Badge label={plan.billing_interval} variant="gold" />
                </div>
                <p className="mt-2 text-2xl font-black text-gold-600">{formatTZS(plan.price_tsh)}</p>
                <p className="mt-1 break-words text-xs text-slate-500">{plan.description ?? "—"}</p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-500">
                  <span className="rounded bg-slate-100 px-2 py-0.5">{plan.max_users == null ? "Unlimited" : plan.max_users} users</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5">{plan.max_events == null ? "Unlimited" : plan.max_events} events</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5">{plan.max_guests == null ? "Unlimited" : plan.max_guests} guests</span>
                </div>
                <p className="mt-3 text-xs font-semibold text-slate-600">{Object.values(planFeatures).filter(Boolean).length}/{activeFeatures.length} features enabled</p>
                <div className="mt-3 flex flex-wrap gap-1">
                  {activeFeatures.filter((f) => planFeatures[f.key]).map((f) => (
                    <span key={f.key} className="break-words rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">{f.label}</span>
                  ))}
                </div>
                <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
                  <Button variant="ghost" size="sm" className="flex-1" onClick={() => { setEditPlan(plan); setFeatures(featuresFromPlan(plan.features, catalog)); }}><Edit2 className="h-4 w-4" /> Edit</Button>
                  <Button variant="ghost" size="sm" className="flex-1 text-rose-600" onClick={() => setDeleteConfirm(plan.id)}><Trash2 className="h-4 w-4" /> Delete</Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Create Plan" size="lg">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input label="Code" name="code" required />
            <Input label="Name" name="name" required />
          </div>
          <Input label="Description" name="description" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input label="Price (TZS)" name="price_tsh" type="number" required />
            <Select label="Billing Interval" name="billing_interval" defaultValue="monthly">
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input label="Max Users" name="max_users" type="number" />
            <Input label="Max Events" name="max_events" type="number" />
            <Input label="Max Guests" name="max_guests" type="number" />
          </div>
          <FeaturePicker features={activeFeatures} value={features} onToggle={toggleFeature} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={createMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!editPlan} onClose={() => setEditPlan(null)} title="Edit Plan" size="lg">
        {editPlan && (
          <form onSubmit={handleUpdate} className="space-y-4">
            <Input label="Name" name="name" defaultValue={editPlan.name} />
            <Input label="Description" name="description" defaultValue={editPlan.description ?? ""} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input label="Price (TZS)" name="price_tsh" type="number" defaultValue={editPlan.price_tsh} />
              <Select label="Billing Interval" name="billing_interval" defaultValue={editPlan.billing_interval}>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Input label="Max Users" name="max_users" type="number" defaultValue={editPlan.max_users ?? ""} />
              <Input label="Max Events" name="max_events" type="number" defaultValue={editPlan.max_events ?? ""} />
              <Input label="Max Guests" name="max_guests" type="number" defaultValue={editPlan.max_guests ?? ""} />
            </div>
            <FeaturePicker features={activeFeatures} value={features} onToggle={toggleFeature} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => setEditPlan(null)}>Cancel</Button>
              <Button type="submit" isLoading={updateMutation.isPending}>Save</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={!!deleteConfirm} onClose={() => setDeleteConfirm(null)} title="Delete Plan" size="sm">
        <p className="text-sm text-slate-600">Delete this plan? This cannot be undone.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleteConfirm(null)}>Cancel</Button>
          <Button variant="danger" onClick={() => deleteMutation.mutate(deleteConfirm!)} isLoading={deleteMutation.isPending}>Delete</Button>
        </div>
      </Modal>

      <Modal isOpen={catalogOpen} onClose={() => setCatalogOpen(false)} title="Manage feature catalog" size="lg">
        <div className="space-y-4">
          <form onSubmit={handleFeatureSubmit} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
              {editingFeature ? `Edit feature: ${editingFeature}` : "Add feature"}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input label="Key" value={featureForm.key} onChange={(e) => setFeatureForm((p) => ({ ...p, key: e.target.value }))} placeholder="e.g. event_checkin" required disabled={!!editingFeature} />
              <Input label="Label" value={featureForm.label} onChange={(e) => setFeatureForm((p) => ({ ...p, label: e.target.value }))} placeholder="e.g. Event check-in" required />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select label="Category" value={featureForm.category} onChange={(e) => setFeatureForm((p) => ({ ...p, category: e.target.value }))}>
                {categoryOptions.map((c) => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
              </Select>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-slate-600">Status</span>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700">
                  <input type="checkbox" checked={featureForm.is_active} onChange={(e) => setFeatureForm((p) => ({ ...p, is_active: e.target.checked }))} className="h-4 w-4 accent-gold-500" />
                  Active (available to plans)
                </label>
              </div>
            </div>
            <Input label="Description" value={featureForm.description} onChange={(e) => setFeatureForm((p) => ({ ...p, description: e.target.value }))} placeholder="Optional" />
            <div className="flex flex-wrap justify-end gap-2">
              {editingFeature && (
                <Button type="button" variant="ghost" size="sm" onClick={() => { setEditingFeature(null); setFeatureForm(emptyFeatureForm()); }}>Cancel edit</Button>
              )}
              <Button type="submit" size="sm" isLoading={featureSaveMutation.isPending}>{editingFeature ? "Save feature" : "Add feature"}</Button>
            </div>
          </form>

          {catalogLoading && <p className="text-xs text-slate-500">Loading catalog…</p>}
          <div className="space-y-4">
            {groupByCategory(catalog).map((group) => (
              <div key={group.category}>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{group.category.replace(/_/g, " ")}</p>
                <div className="space-y-2">
                  {group.features.map((f) => (
                    <div key={f.key} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-100 p-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-words text-sm font-semibold text-slate-800">{f.label}</span>
                          <Badge label={f.is_active ? "Active" : "Inactive"} variant={f.is_active ? "active" : "slate"} />
                        </div>
                        <p className="break-words font-mono text-[10px] text-slate-400">{f.key}</p>
                        {f.description && <p className="break-words text-xs text-slate-500">{f.description}</p>}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button variant="ghost" size="sm" onClick={() => {
                          setEditingFeature(f.key);
                          setFeatureForm({ key: f.key, label: f.label, category: f.category || "general", description: f.description ?? "", is_active: f.is_active !== false });
                        }}><Edit2 className="h-3.5 w-3.5" /> Edit</Button>
                        <Button variant="ghost" size="sm" className="text-rose-600" onClick={() => setDeleteFeatureKey(f.key)}><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <Modal isOpen={!!deleteFeatureKey} onClose={() => setDeleteFeatureKey(null)} title="Delete feature" size="sm">
        <p className="break-words text-sm text-slate-600">
          Remove <span className="font-semibold">{deleteFeatureKey}</span> from the feature catalog? Plans will no longer offer it.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleteFeatureKey(null)}>Cancel</Button>
          <Button variant="danger" isLoading={featureDeleteMutation.isPending} onClick={() => deleteFeatureKey && featureDeleteMutation.mutate({ key: deleteFeatureKey })}>Delete</Button>
        </div>
      </Modal>
    </div>
  );
}

function FeaturePicker({ features, value, onToggle }: { features: CatalogFeature[]; value: Record<string, boolean>; onToggle: (k: string) => void }) {
  const count = features.filter((f) => value[f.key]).length;
  return (
    <div>
      <label className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-600">
        <Package className="h-3.5 w-3.5" /> Feature Access ({count}/{features.length} enabled)
      </label>
      <div className="space-y-3 rounded-lg border border-slate-200 p-3">
        {groupByCategory(features).map((group) => (
          <div key={group.category}>
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{group.category.replace(/_/g, " ")}</p>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {group.features.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => onToggle(f.key)}
                  title={f.description ?? undefined}
                  className={cn(
                    "flex items-start gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium transition",
                    value[f.key] ? "bg-navy-950 text-gold-400" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  )}
                >
                  {value[f.key] && <Check className="mt-0.5 h-3 w-3 shrink-0" />}
                  <span className="break-words">{f.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
        {features.length === 0 && (
          <p className="break-words text-xs text-slate-500">No active features in the catalog yet. Use "Manage feature catalog" to add some.</p>
        )}
      </div>
      <p className="mt-1.5 text-[10px] text-slate-400">
        These features define what an account on this plan can access (enforced by the backend).
      </p>
    </div>
  );
}
