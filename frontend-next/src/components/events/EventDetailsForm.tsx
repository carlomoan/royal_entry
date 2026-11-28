"use client";
// Editable event details for the overview tab (title, date, venue, theme, etc.).
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Save } from "lucide-react";
import toast from "react-hot-toast";
import api from "@/lib/api";
import { Badge, Button, Card, Input, Textarea } from "@/components/ui";
import { cn } from "@/lib/utils";

type DetailsForm = {
  title: string;
  description: string;
  event_date: string;
  event_time: string;
  venue_name: string;
  venue_address: string;
  dress_code: string;
  card_theme: string;
  main_characters: string;
  guest_count_expected: string;
  rsvp_deadline: string;
};

const EMPTY_FORM: DetailsForm = {
  title: "",
  description: "",
  event_date: "",
  event_time: "",
  venue_name: "",
  venue_address: "",
  dress_code: "",
  card_theme: "",
  main_characters: "",
  guest_count_expected: "",
  rsvp_deadline: "",
};

const FIELD_KEYS = Object.keys(EMPTY_FORM) as (keyof DetailsForm)[];

const backendError = (e: any, fallback: string) =>
  e?.response?.data?.error?.message ?? e?.response?.data?.message ?? e?.message ?? fallback;

function asText(value: unknown): string {
  return value == null ? "" : String(value);
}

function asDateInput(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 10) : "";
}

function isMissing(key: keyof DetailsForm, value: string): boolean {
  if (!value.trim()) return true;
  return key === "guest_count_expected" && Number(value) <= 0;
}

function DetailField({
  label,
  value,
  missing,
  onChange,
  type = "text",
  placeholder,
  full,
  multiline,
  disabled,
}: {
  label: string;
  value: string;
  missing: boolean;
  onChange: (value: string) => void;
  type?: "text" | "date" | "number";
  placeholder?: string;
  full?: boolean;
  multiline?: boolean;
  disabled?: boolean;
}) {
  const id = `event-details-${label.toLowerCase().replace(/\s+/g, "-")}`;
  const fieldClass = cn(
    "w-full break-words",
    missing && "border-amber-300 bg-amber-50/60 ring-2 ring-amber-200"
  );

  return (
    <div className={cn(full && "sm:col-span-2")}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-slate-600">
          {label}
        </label>
        {missing && (
          <Badge label="Missing" variant="gold" className="px-1.5 py-0 text-[10px]" />
        )}
      </div>
      {multiline ? (
        <Textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
          placeholder={placeholder}
          disabled={disabled}
          className={fieldClass}
        />
      ) : (
        <Input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          min={type === "number" ? 1 : undefined}
          className={fieldClass}
        />
      )}
    </div>
  );
}

export default function EventDetailsForm({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<DetailsForm>(EMPTY_FORM);
  const [saved, setSaved] = useState<DetailsForm>(EMPTY_FORM);

  const { data: summary, isLoading } = useQuery({
    queryKey: ["event-summary", eventId],
    queryFn: async () => (await api.get(`/events/${eventId}/summary`)).data.data,
    enabled: !!eventId && eventId !== "undefined",
  });

  const event = summary?.event;

  useEffect(() => {
    if (!event) return;
    const next: DetailsForm = {
      title: asText(event.title),
      description: asText(event.description),
      event_date: asDateInput(event.event_date),
      event_time: asText(event.event_time),
      venue_name: asText(event.venue_name),
      venue_address: asText(event.venue_address),
      dress_code: asText(event.dress_code),
      card_theme: asText(event.card_theme),
      main_characters: asText(event.main_characters),
      guest_count_expected:
        event.guest_count_expected == null ? "" : String(event.guest_count_expected),
      rsvp_deadline: asDateInput(event.rsvp_deadline),
    };
    setForm(next);
    setSaved(next);
  }, [event]);

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) => api.put(`/events/${eventId}`, payload),
    onSuccess: (response: any) => {
      qc.invalidateQueries({ queryKey: ["event-summary", eventId] });
      toast.success(response?.data?.message ?? "Event details saved");
    },
    onError: (e: any) => toast.error(backendError(e, "Failed to save event details")),
  });

  const set = (key: keyof DetailsForm, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const completedCount = FIELD_KEYS.filter((key) => !isMissing(key, form[key])).length;
  const changedKeys = FIELD_KEYS.filter((key) => form[key] !== saved[key]);
  const isLive = event?.status === "active" || event?.status === "completed";

  const handleSave = () => {
    if (isLive || !changedKeys.length) return;

    // The API cannot clear an existing RSVP deadline; it keeps the current value.
    if (form.rsvp_deadline.trim() === "" && saved.rsvp_deadline.trim() !== "") {
      toast.error("RSVP deadline cannot be cleared here — set a new date instead.");
      return;
    }

    const payload: Record<string, unknown> = {};
    for (const key of changedKeys) {
      if (key === "guest_count_expected") {
        payload[key] = form[key].trim() === "" ? null : Number(form[key]);
      } else if (key === "rsvp_deadline" && !form[key].trim()) {
        continue;
      } else {
        payload[key] = form[key].trim();
      }
    }
    if (!Object.keys(payload).length) return;
    saveMutation.mutate(payload);
  };

  if (isLoading) {
    return (
      <Card title="Complete event details">
        <p className="text-sm text-slate-500">Loading event details…</p>
      </Card>
    );
  }
  if (!event) return null;

  return (
    <Card title="Complete event details">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl break-words text-sm text-slate-600">
            Fill in the missing information so guest cards and invitations show complete details.
          </p>
          <div className="flex items-center gap-3">
            <span className="whitespace-nowrap text-xs font-semibold text-slate-500">
              {completedCount} of 11 details completed
            </span>
            <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gold-500 transition-all"
                style={{ width: `${(completedCount / FIELD_KEYS.length) * 100}%` }}
              />
            </div>
          </div>
        </div>

        {isLive && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
            <div className="break-words">
              <p className="font-semibold">Deactivate this event to edit</p>
              <p className="text-xs">
                Deactivate this event before editing its details, then activate it again.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DetailField
            label="Title"
            value={form.title}
            missing={isMissing("title", form.title)}
            onChange={(v) => set("title", v)}
            placeholder="e.g. Summer Wedding Reception"
          />
          <DetailField
            label="Description"
            value={form.description}
            missing={isMissing("description", form.description)}
            onChange={(v) => set("description", v)}
            placeholder="A short description for invitations and guest cards"
            full
            multiline
          />
          <DetailField
            label="Event date"
            type="date"
            value={form.event_date}
            missing={isMissing("event_date", form.event_date)}
            onChange={(v) => set("event_date", v)}
          />
          <DetailField
            label="Time"
            value={form.event_time}
            missing={isMissing("event_time", form.event_time)}
            onChange={(v) => set("event_time", v)}
            placeholder="e.g. 6:00 PM"
          />
          <DetailField
            label="Venue name"
            value={form.venue_name}
            missing={isMissing("venue_name", form.venue_name)}
            onChange={(v) => set("venue_name", v)}
            placeholder="e.g. Grand Hall"
          />
          <DetailField
            label="Venue address"
            value={form.venue_address}
            missing={isMissing("venue_address", form.venue_address)}
            onChange={(v) => set("venue_address", v)}
            placeholder="Street, city"
          />
          <DetailField
            label="Dress code"
            value={form.dress_code}
            missing={isMissing("dress_code", form.dress_code)}
            onChange={(v) => set("dress_code", v)}
            placeholder="e.g. Formal"
          />
          <DetailField
            label="Card theme"
            value={form.card_theme}
            missing={isMissing("card_theme", form.card_theme)}
            onChange={(v) => set("card_theme", v)}
            placeholder="e.g. Gold and navy"
          />
          <DetailField
            label="Main characters"
            value={form.main_characters}
            missing={isMissing("main_characters", form.main_characters)}
            onChange={(v) => set("main_characters", v)}
            placeholder="e.g. The couple, family members"
            full
          />
          <DetailField
            label="Expected guests"
            type="number"
            value={form.guest_count_expected}
            missing={isMissing("guest_count_expected", form.guest_count_expected)}
            onChange={(v) => set("guest_count_expected", v)}
            placeholder="e.g. 150"
          />
          <DetailField
            label="RSVP deadline"
            type="date"
            value={form.rsvp_deadline}
            missing={isMissing("rsvp_deadline", form.rsvp_deadline)}
            onChange={(v) => set("rsvp_deadline", v)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="break-words text-xs text-slate-400">
            Saved details appear on guest cards and invitations.
          </p>
          <Button
            onClick={handleSave}
            isLoading={saveMutation.isPending}
            disabled={isLive || !changedKeys.length}
          >
            <Save className="h-4 w-4" /> Save details
          </Button>
        </div>
      </div>
    </Card>
  );
}
