"use client";
// Public event registration (/register/<event>) — attendees submit their details
// before the event; an organizer approves the registration and a badge is created.
import { useState, type FormEvent } from "react";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  AlertCircle, CalendarDays, CheckCircle2, ClipboardList, Loader2, MapPin, UserRound,
} from "lucide-react";
import api from "@/lib/api";
import { Button, Card, Input } from "@/components/ui";
import BrandLogo from "@/components/brand/BrandLogo";
import { formatDate } from "@/lib/utils";

type EventInfo = {
  event_id?: string;
  title: string;
  venue?: string | null;
  event_date?: string | null;
};

type RegistrationPayload = {
  full_name: string;
  email?: string;
  phone?: string;
  organization?: string;
  role?: string;
  form_data: { dietary_needs: string; t_shirt_size: string };
};

type RegistrationResult = {
  id?: string;
  reference?: string;
  queued_offline?: boolean;
};

type ApiError = {
  response?: { data?: { error?: { message?: string }; message?: string } };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EventRegistrationPage() {
  const router = useRouter();
  const eventId = typeof router.query.event === "string" ? router.query.event : undefined;

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [organization, setOrganization] = useState("");
  const [role, setRole] = useState("");
  const [dietaryNeeds, setDietaryNeeds] = useState("");
  const [tshirtSize, setTshirtSize] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<RegistrationResult | null>(null);

  const { data: info, isLoading, isError } = useQuery<EventInfo>({
    queryKey: ["public-event-info", eventId],
    queryFn: async () => (await api.get(`/public/w/${encodeURIComponent(eventId!)}`)).data.data,
    enabled: !!eventId,
    retry: 1,
  });

  const registration = useMutation<RegistrationResult, ApiError, RegistrationPayload>({
    mutationFn: async (payload) =>
      (await api.post(`/public/events/${encodeURIComponent(eventId!)}/registrations`, payload)).data,
    onSuccess: (data) => {
      setSubmitError(null);
      setResult(data ?? {});
      toast.success(
        data?.queued_offline
          ? "Saved offline — your registration will be submitted when you reconnect."
          : "Registration submitted"
      );
    },
    onError: (error) => {
      const message =
        error?.response?.data?.error?.message ??
        error?.response?.data?.message ??
        "Could not submit your registration. Please try again.";
      setSubmitError(message);
      toast.error(message);
    },
  });

  if (!router.isReady || (isLoading && !info)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-6 text-white">
        <Loader2 className="h-8 w-8 animate-spin text-gold-400" />
        <p className="text-sm text-white/70">Loading event details…</p>
      </div>
    );
  }

  if (!eventId || isError || !info) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-400" />
          <h1 className="mt-3 break-words text-xl font-bold text-navy-950">Invalid registration link</h1>
          <p className="mt-2 break-words text-sm text-slate-600">
            This link may have expired or is no longer valid. Please check with your organizer for a new one.
          </p>
        </div>
      </div>
    );
  }

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!fullName.trim()) nextErrors.full_name = "Full name is required.";
    if (email.trim() && !EMAIL_RE.test(email.trim())) nextErrors.email = "Enter a valid email address.";
    setErrors(nextErrors);
    const firstError = Object.values(nextErrors)[0];
    if (firstError) {
      toast.error(firstError);
      return;
    }
    setSubmitError(null);
    registration.mutate({
      full_name: fullName.trim(),
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      organization: organization.trim() || undefined,
      role: role.trim() || undefined,
      form_data: {
        dietary_needs: dietaryNeeds.trim(),
        t_shirt_size: tshirtSize.trim(),
      },
    });
  };

  const resetForm = () => {
    setResult(null);
    setFullName("");
    setEmail("");
    setPhone("");
    setOrganization("");
    setRole("");
    setDietaryNeeds("");
    setTshirtSize("");
    setErrors({});
    setSubmitError(null);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-6 text-center text-white">
          <div className="flex justify-center">
            <BrandLogo
              showName
              className="h-10 w-10"
              nameClassName="text-sm font-bold uppercase tracking-[0.3em] text-white"
            />
          </div>
          <h1 className="mt-3 break-words text-2xl font-black sm:text-3xl">Event registration</h1>
          <p className="mt-1 break-words text-sm text-white/70">Submit your details to secure your place.</p>
        </div>

        <Card className="overflow-hidden p-0 shadow-2xl">
          <div className="bg-navy-950 px-5 py-6 text-white sm:px-8">
            <p className="text-xs font-semibold uppercase tracking-widest text-gold-400">Registering for</p>
            <h2 className="mt-1 break-words text-xl font-black sm:text-2xl">{info.title}</h2>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/70">
              <span className="inline-flex items-center gap-2 break-words">
                <CalendarDays className="h-4 w-4 flex-shrink-0 text-gold-400" />
                {formatDate(info.event_date)}
              </span>
              {info.venue && (
                <span className="inline-flex items-center gap-2 break-words">
                  <MapPin className="h-4 w-4 flex-shrink-0 text-gold-400" />
                  {info.venue}
                </span>
              )}
            </div>
          </div>

          {result ? (
            <div className="space-y-5 p-5 sm:p-8">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
                <h3 className="mt-3 break-words text-lg font-bold text-emerald-900">Registration submitted</h3>
                {result.reference ? (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Your reference</p>
                    <p className="mt-1 break-words font-mono text-lg font-bold text-navy-950">{result.reference}</p>
                  </div>
                ) : (
                  <p className="mt-3 break-words text-sm text-emerald-800">
                    Your registration was saved on this device and will be submitted when you reconnect.
                  </p>
                )}
                <p className="mt-3 break-words text-sm text-emerald-800">
                  Your registration is pending approval. A badge will be prepared once approved.
                </p>
              </div>
              <Button type="button" variant="secondary" className="w-full" onClick={resetForm}>
                Register another attendee
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6 p-5 sm:p-8">
              <div>
                <div className="mb-4 flex items-center gap-2">
                  <ClipboardList className="h-5 w-5 text-gold-600" />
                  <h3 className="text-base font-bold text-slate-900">Your details</h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Full name *"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    error={errors.full_name}
                    placeholder="e.g. Jane Doe"
                    autoComplete="name"
                    className="sm:col-span-2"
                  />
                  <Input
                    label="Email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    error={errors.email}
                    placeholder="jane@example.com"
                    autoComplete="email"
                    className="sm:col-span-2"
                  />
                  <Input
                    label="Phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+255 712 345 678"
                    autoComplete="tel"
                  />
                  <Input
                    label="Organization"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="Company or institution"
                    autoComplete="organization"
                  />
                  <Input
                    label="Role / position"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="e.g. Operations Manager"
                    autoComplete="organization-title"
                    className="sm:col-span-2"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-6">
                <div className="mb-4 flex items-center gap-2">
                  <UserRound className="h-5 w-5 text-gold-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    Additional information <span className="text-sm font-normal text-slate-400">(optional)</span>
                  </h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Dietary needs"
                    value={dietaryNeeds}
                    onChange={(e) => setDietaryNeeds(e.target.value)}
                    placeholder="e.g. Vegetarian, no nuts"
                  />
                  <Input
                    label="T-shirt size"
                    value={tshirtSize}
                    onChange={(e) => setTshirtSize(e.target.value)}
                    placeholder="e.g. M"
                  />
                </div>
              </div>

              {submitError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                  <span className="break-words">{submitError}</span>
                </div>
              )}

              <Button type="submit" size="lg" className="w-full" isLoading={registration.isPending}>
                {registration.isPending ? "Submitting…" : "Submit registration"}
              </Button>
              <p className="text-center text-xs text-slate-400">
                Your details are reviewed by the organizer before a badge is issued.
              </p>
            </form>
          )}
        </Card>

        <p className="mt-6 text-center text-xs text-white/50">Powered by RoyalEntry</p>
      </div>
    </div>
  );
}
