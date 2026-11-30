"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Users, Plus, Edit2, Trash2, Loader2, Building2, Unlink, Link2, Globe, Ban } from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { Card, Badge, Button, Modal, Input, Select } from "@/components/ui";
import { DataTable, type ColumnDef, type FilterOption, type BulkAction } from "@/components/ui/DataTable";
import { formatDate } from "@/lib/utils";
import { UserProfileModal } from "@/components/modals/UserProfileModal";

const ROLE_LABELS: Record<string, string> = {
  superadmin: "Super Admin", platform_admin: "Platform Admin", system_admin: "System Admin",
  account_admin: "Account Admin", event_manager: "Event Manager", event_accountant: "Event Accountant",
  secretary: "Secretary", scanner_attendant: "Scanner Attendant", viewer: "Viewer",
};
const PLATFORM_ROLES = ["superadmin", "platform_admin", "system_admin"];
const ACCOUNT_ROLES = ["account_admin", "event_manager", "event_accountant", "secretary", "scanner_attendant", "viewer"];

export default function UsersPage() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<any | null>(null);
  const [assignUser, setAssignUser] = useState<any | null>(null); // assign/remove modal
  const [profileUser, setProfileUser] = useState<any | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  const { data: users = [], isLoading } = useQuery({
    queryKey: ["platform-users"],
    queryFn: async () => (await api.get("/platform/users")).data.data,
  });
  const { data: customers = [] } = useQuery({
    queryKey: ["platform-customers"],
    queryFn: async () => (await api.get("/platform/customers")).data.data,
  });

  const createMutation = useMutation({
    mutationFn: (payload: any) => api.post("/platform/users", payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform-users"] }); setCreateOpen(false); toast.success("User created"); },
    onError: (e: any) => toast.error(e?.response?.data?.error?.message ?? "Failed to create user (account users must be assigned to an organization)"),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) => api.put(`/platform/users/${id}`, payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform-users"] }); setEditUser(null); toast.success("User updated"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/platform/users/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform-users"] }); setDeleteConfirm(null); toast.success("User deleted"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });

  // Assign or remove a user from an account
  const assignMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) => api.put(`/platform/users/${id}`, payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["platform-users"] }); setAssignUser(null); toast.success("User account updated"); },
    onError: (e: any) => toast.error(e?.message ?? "Failed"),
  });

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    const role = (f.elements.namedItem("role") as HTMLSelectElement).value;
    createMutation.mutate({
      organization_id: (f.elements.namedItem("organization_id") as HTMLSelectElement).value || undefined,
      email: (f.elements.namedItem("email") as HTMLInputElement).value,
      password: (f.elements.namedItem("password") as HTMLInputElement).value,
      full_name: (f.elements.namedItem("full_name") as HTMLInputElement).value,
      phone: (f.elements.namedItem("phone") as HTMLInputElement).value || undefined,
      role,
    });
  };

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editUser) return;
    const f = e.currentTarget;
    const payload: any = {
      role: (f.elements.namedItem("role") as HTMLSelectElement).value || undefined,
      is_active: (f.elements.namedItem("is_active") as HTMLInputElement).checked,
      full_name: (f.elements.namedItem("full_name") as HTMLInputElement).value || undefined,
      phone: (f.elements.namedItem("phone") as HTMLInputElement).value || undefined,
      email: (f.elements.namedItem("email") as HTMLInputElement).value || undefined,
    };
    updateMutation.mutate({ id: editUser.id, payload });
  };

  const handleAssign = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!assignUser) return;
    const f = e.currentTarget;
    const orgSel = f.elements.namedItem("organization_id") as HTMLSelectElement;
    const roleSel = f.elements.namedItem("role") as HTMLSelectElement;
    const orgValue = orgSel.value;
    assignMutation.mutate({
      id: assignUser.id,
      payload: {
        organization_id: orgValue || null,
        role: roleSel.value || undefined,
      },
    });
  };

  // Computed fields let the shared DataTable's generic filters keep the original
  // global/unassigned account and active/suspended status semantics.
  const tableUsers = users.map((u: any) => ({
    ...u,
    accountFilter: PLATFORM_ROLES.includes(u.role) ? "global" : u.organization_id ? String(u.organization_id) : "unassigned",
    statusFilter: u.is_active ? "active" : "suspended",
  }));

  const columns: ColumnDef<any>[] = [
    {
      key: "full_name", label: "Name", sortable: true,
      render: (u) => (
        <button onClick={() => setProfileUser(u)} className="font-medium text-slate-900 transition hover:text-gold-700 hover:underline" title="View user profile">
          {u.full_name}
        </button>
      ),
    },
    { key: "email", label: "Email", sortable: true, render: (u) => <span className="text-slate-500">{u.email}</span> },
    {
      key: "accountFilter", label: "Account",
      render: (u) => PLATFORM_ROLES.includes(u.role) ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-1 text-xs font-medium text-violet-700"><Globe className="h-3 w-3" /> Global</span>
      ) : u.organization_name ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-gold-50 px-2 py-1 text-xs font-medium text-gold-700"><Building2 className="h-3 w-3" /> {u.organization_name}</span>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700"><Unlink className="h-3 w-3" /> Unassigned</span>
      ),
    },
    { key: "role", label: "Role", sortable: true, render: (u) => <Badge label={ROLE_LABELS[u.role] ?? u.role} variant={PLATFORM_ROLES.includes(u.role) ? "gold" : "blue"} /> },
    { key: "statusFilter", label: "Status", sortable: true, render: (u) => <Badge label={u.is_active ? "active" : "suspended"} variant={u.is_active ? "green" : "rose"} /> },
    { key: "created_at", label: "Joined", sortable: true, render: (u) => <span className="text-xs text-slate-500">{formatDate(u.created_at)}</span> },
    {
      key: "actions", label: "Actions",
      render: (u) => (
        <div className="flex items-center gap-1.5">
          <button onClick={() => setAssignUser(u)} title="Assign to account" className="rounded p-1 text-sky-600 hover:bg-sky-50"><Link2 className="h-4 w-4" /></button>
          <button onClick={() => setEditUser(u)} className="rounded p-1 text-gold-700 hover:bg-gold-50"><Edit2 className="h-4 w-4" /></button>
          <button onClick={() => setDeleteConfirm(u.id)} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
        </div>
      ),
    },
  ];

  const filters: FilterOption[] = [
    { key: "role", label: "Role", options: [...PLATFORM_ROLES, ...ACCOUNT_ROLES].map((r) => ({ value: r, label: ROLE_LABELS[r] })) },
    {
      key: "accountFilter", label: "Account",
      options: [
        { value: "global", label: "Global (platform)" },
        { value: "unassigned", label: "Unassigned" },
        ...customers.map((c: any) => ({ value: String(c.organization_id), label: c.display_name })),
      ],
    },
    { key: "statusFilter", label: "Status", options: [{ value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }] },
  ];

  const bulkActions: BulkAction[] = [
    {
      key: "delete", label: "Delete", icon: <Trash2 className="h-3.5 w-3.5" />,
      onClick: (ids) => ids.forEach((id) => deleteMutation.mutate(id)),
    },
    {
      key: "suspend", label: "Suspend", icon: <Ban className="h-3.5 w-3.5" />,
      onClick: (ids) => {
        ids.forEach((id) => {
          api.put(`/platform/users/${id}`, { is_active: false }).then(() => qc.invalidateQueries({ queryKey: ["platform-users"] }));
        });
        toast.success(`Suspended ${ids.length} user(s)`);
      },
    },
    {
      key: "assign", label: "Assign", icon: <Link2 className="h-3.5 w-3.5" />,
      onClick: (ids) => toast(`Assign ${ids.length} user(s) — use individual Assign button or open bulk-assign modal`, { icon: 'ℹ️' }),
    },
  ];

  const removeFromAccount = (id: string) => {
    assignMutation.mutate({ id, payload: { organization_id: null } });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Platform Users</h1>
          <p className="text-sm text-slate-500">
            Manage users and assign them to accounts. Only superadmin & system_admin see the global view.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> Add user</Button>
      </div>


      {isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : users.length === 0 ? (
        <Card><div className="py-12 text-center"><Users className="mx-auto mb-3 h-10 w-10 text-slate-200" /><p className="font-medium text-slate-600">No users yet</p></div></Card>
      ) : (
        <Card title={`All Users (${users.length})`}>
          <DataTable
            data={tableUsers}
            columns={columns}
            searchPlaceholder="Search by name, email, or role..."
            searchFields={["full_name", "email", "role"]}
            filters={filters}
            sortField="full_name"
            sortDir="asc"
            bulkActions={bulkActions}
            emptyMessage="No users match the current filters."
          />
        </Card>
      )}

      {/* Create modal */}
      <Modal isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Add User" size="lg">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Input label="Email" name="email" type="email" required />
            <Input label="Full name" name="full_name" required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Select label="Role" name="role" required>
              <option value="">Select role</option>
              {[...PLATFORM_ROLES, ...ACCOUNT_ROLES].map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </Select>
            <Select label="Account" name="organization_id">
              <option value="">No account (platform roles only)</option>
              {customers.map((c: any) => <option key={c.organization_id} value={c.organization_id}>{c.display_name}</option>)}
            </Select>
          </div>
          <Input label="Phone" name="phone" />
          <Input label="Password" name="password" type="password" required />
          <p className="text-xs text-slate-400">
            Superadmin & system_admin have no account (global view). Other users must be assigned to an account and given a role.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" isLoading={createMutation.isPending}>Create</Button>
          </div>
        </form>
      </Modal>

      {/* Assign/Remove account modal */}
      <Modal isOpen={!!assignUser} onClose={() => setAssignUser(null)} title={assignUser ? `Manage Account: ${assignUser.full_name}` : ""} size="lg">
        {assignUser && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Assign <strong>{assignUser.email}</strong> to an account with a role, or remove them from their account.
            </p>
            <form onSubmit={handleAssign} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Select label="Account" name="organization_id" defaultValue={assignUser.organization_id ?? ""}>
                  <option value="">— No account —</option>
                  {customers.map((c: any) => <option key={c.organization_id} value={c.organization_id}>{c.display_name}</option>)}
                </Select>
                <Select label="Role" name="role" defaultValue={assignUser.role}>
                  {ACCOUNT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </Select>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" type="button" onClick={() => setAssignUser(null)}>Cancel</Button>
                <Button type="submit" isLoading={assignMutation.isPending}><Link2 className="h-4 w-4" /> Save assignment</Button>
              </div>
            </form>

            {assignUser.organization_id && (
              <div className="border-t border-slate-100 pt-4">
                <Button
                  variant="ghost"
                  onClick={() => removeFromAccount(assignUser.id)}
                  isLoading={assignMutation.isPending}
                  className="w-full text-rose-600"
                >
                  <Unlink className="h-4 w-4" /> Remove from current account
                </Button>
                <p className="mt-2 text-xs text-slate-400">
                  Removed user will only be able to view their profile until reassigned.
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edit modal */}
      <Modal isOpen={!!editUser} onClose={() => setEditUser(null)} title="Edit User" size="lg">
        {editUser && (
          <form onSubmit={handleUpdate} className="space-y-4">
            <Input label="Full name" name="full_name" defaultValue={editUser.full_name} />
            <Input label="Email" name="email" type="email" defaultValue={editUser.email} />
            <Input label="Phone" name="phone" defaultValue={editUser.phone ?? ""} />
            <Select label="Role" name="role" defaultValue={editUser.role}>
              {[...PLATFORM_ROLES, ...ACCOUNT_ROLES].map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </Select>
            <label className="flex items-center gap-3">
              <input type="checkbox" name="is_active" defaultChecked={editUser.is_active} className="h-4 w-4 rounded accent-gold-500" />
              <span className="text-sm font-medium text-slate-700">Account active</span>
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => setEditUser(null)}>Cancel</Button>
              <Button type="submit" isLoading={updateMutation.isPending}>Save</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete modal */}
      <Modal isOpen={!!deleteConfirm} onClose={() => setDeleteConfirm(null)} title="Delete User" size="sm">
        <p className="text-sm text-slate-600">Delete this user? This cannot be undone.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleteConfirm(null)}>Cancel</Button>
          <Button variant="danger" onClick={() => deleteMutation.mutate(deleteConfirm!)} isLoading={deleteMutation.isPending}>Delete</Button>
        </div>
      </Modal>

      {/* User profile modal */}
      {profileUser && (
        <UserProfileModal user={profileUser} onClose={() => setProfileUser(null)} />
      )}
    </div>
  );
}