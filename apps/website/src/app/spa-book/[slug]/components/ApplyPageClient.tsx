"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { filterZonesByVisitorCountry, type SpaDeliveryZone } from "@hotel-pms/types";
import { SpaPortalShell } from "./SpaPortalShell";
import {
  IconCheck,
  IconChevronRight,
  IconShield,
  IconSparkle,
  IconX,
} from "./Icons";
import { spaPortalHref, type SpaInfo } from "./types";

type ZoneOption = {
  id: string;
  name: string;
  country?: string | null;
  city?: string | null;
};

type ApplyPageClientProps = {
  slug: string;
  locationCode: string;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
};

const COUNTRY_OPTIONS: Array<{ code: string; name: string; dial: string; securityLabel: string; securityPlaceholder: string }> = [
  { code: "NG", name: "Nigeria", dial: "+234", securityLabel: "NIN (11-digit National Identity Number)", securityPlaceholder: "e.g. 12345678901" },
  { code: "GH", name: "Ghana", dial: "+233", securityLabel: "Ghana Card Number", securityPlaceholder: "e.g. GHA-123456789-0" },
  { code: "ZA", name: "South Africa", dial: "+27", securityLabel: "South African ID / Passport Number", securityPlaceholder: "13-digit SA ID or passport #" },
  { code: "KE", name: "Kenya", dial: "+254", securityLabel: "National ID / Good Conduct Certificate Ref", securityPlaceholder: "ID or PCC reference" },
  { code: "UG", name: "Uganda", dial: "+256", securityLabel: "National ID (NIN) Number", securityPlaceholder: "14-character NIN" },
  { code: "TZ", name: "Tanzania", dial: "+255", securityLabel: "NIDA National ID Number", securityPlaceholder: "20-digit NIDA number" },
  { code: "RW", name: "Rwanda", dial: "+250", securityLabel: "Rwandan National ID Number", securityPlaceholder: "16-digit National ID" },
  { code: "SN", name: "Senegal", dial: "+221", securityLabel: "CNI / National ID Number", securityPlaceholder: "National ID or passport #" },
  { code: "CI", name: "Côte d'Ivoire", dial: "+225", securityLabel: "CNI / National ID Number", securityPlaceholder: "National ID or passport #" },
  { code: "BJ", name: "Benin", dial: "+229", securityLabel: "CIP / National ID Number", securityPlaceholder: "ID or passport #" },
  { code: "TG", name: "Togo", dial: "+228", securityLabel: "CNI / National ID Number", securityPlaceholder: "ID or passport #" },
  { code: "CM", name: "Cameroon", dial: "+237", securityLabel: "CNI / National ID Number", securityPlaceholder: "ID or passport #" },
  { code: "GA", name: "Gabon", dial: "+241", securityLabel: "National ID / Passport Number", securityPlaceholder: "ID or passport #" },
  { code: "MA", name: "Morocco", dial: "+212", securityLabel: "CIN / National ID Number", securityPlaceholder: "e.g. AB123456" },
  { code: "EG", name: "Egypt", dial: "+20", securityLabel: "Egyptian National ID Number", securityPlaceholder: "14-digit National ID" },
  { code: "ZM", name: "Zambia", dial: "+260", securityLabel: "NRC Number", securityPlaceholder: "e.g. 123456/10/1" },
  { code: "MW", name: "Malawi", dial: "+265", securityLabel: "National ID Number", securityPlaceholder: "8-character ID" },
  { code: "SL", name: "Sierra Leone", dial: "+232", securityLabel: "NIN / National ID Number", securityPlaceholder: "ID or passport #" },
  { code: "ET", name: "Ethiopia", dial: "+251", securityLabel: "Kebele ID / Fayda FIN", securityPlaceholder: "ID or passport #" },
  { code: "GB", name: "United Kingdom", dial: "+44", securityLabel: "DBS Check / Right-to-Work Reference", securityPlaceholder: "DBS certificate or share code" },
  { code: "IE", name: "Ireland", dial: "+353", securityLabel: "PPS / Garda Vetting Status", securityPlaceholder: "Reference or status" },
  { code: "US", name: "United States", dial: "+1", securityLabel: "State ID / Driver's License Number", securityPlaceholder: "License or state ID #" },
  { code: "CA", name: "Canada", dial: "+1", securityLabel: "Driver's License / Provincial ID Number", securityPlaceholder: "License or ID #" },
  { code: "AE", name: "United Arab Emirates", dial: "+971", securityLabel: "Emirates ID Number", securityPlaceholder: "784-YYYY-NNNNNNN-N" },
  { code: "FR", name: "France", dial: "+33", securityLabel: "Carte d'Identité / Passport Number", securityPlaceholder: "ID or passport #" },
  { code: "DE", name: "Germany", dial: "+49", securityLabel: "Personalausweis / Führungszeugnis Ref", securityPlaceholder: "ID or reference #" },
  { code: "NL", name: "Netherlands", dial: "+31", securityLabel: "ID Document / VOG Reference", securityPlaceholder: "ID or reference #" },
  { code: "ES", name: "Spain", dial: "+34", securityLabel: "DNI / NIE Number", securityPlaceholder: "e.g. 12345678A" },
  { code: "IT", name: "Italy", dial: "+39", securityLabel: "Codice Fiscale / ID Number", securityPlaceholder: "ID or passport #" },
  { code: "CH", name: "Switzerland", dial: "+41", securityLabel: "Swiss ID / Permit Number", securityPlaceholder: "ID or permit #" },
  { code: "AU", name: "Australia", dial: "+61", securityLabel: "Driver Licence / Police Check Ref", securityPlaceholder: "Licence or check ref" },
  { code: "IN", name: "India", dial: "+91", securityLabel: "Aadhaar / PAN Verification Ref", securityPlaceholder: "Last 4 digits or PAN" },
  { code: "CN", name: "China", dial: "+86", securityLabel: "Resident ID / Passport Number", securityPlaceholder: "ID or passport #" },
  { code: "JP", name: "Japan", dial: "+81", securityLabel: "Residence Card / License Number", securityPlaceholder: "Card or license #" },
  { code: "BR", name: "Brazil", dial: "+55", securityLabel: "CPF / RG Number", securityPlaceholder: "e.g. 000.000.000-00" },
  { code: "MX", name: "Mexico", dial: "+52", securityLabel: "INE / CURP Number", securityPlaceholder: "CURP or INE #" },
];

const ID_DOC_TYPES = [
  "National ID Card",
  "International Passport",
  "Driver's License",
  "Voter's Card",
  "Residence Permit / State ID",
];

const PAYOUT_OPTIONS: Array<{
  value: "DAILY" | "WEEKLY" | "MONTHLY";
  label: string;
  desc: string;
}> = [
  { value: "DAILY", label: "Daily", desc: "Fast daily settlements" },
  { value: "WEEKLY", label: "Weekly", desc: "Most popular cadence" },
  { value: "MONTHLY", label: "Monthly", desc: "Single monthly payout" },
];

export function ApplyPageClient({
  slug,
  locationCode,
  spa,
  locations,
}: ApplyPageClientProps) {
  const [zones, setZones] = useState<ZoneOption[]>(() =>
    (spa.deliveryZones ?? [])
      .filter((z) => z.isActive !== false && z.scope !== "PRODUCT_SHIPPING")
      .map((z) => ({
        id: z.id,
        name: z.name,
        country: z.country ?? null,
        city: z.city ?? null,
      })),
  );
  const [specialtyOptions, setSpecialtyOptions] = useState<string[]>([]);
  const [visitorCountry, setVisitorCountry] = useState<string | null>(
    spa.visitorCountry ?? null,
  );
  const [showAllCountries, setShowAllCountries] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Personal details
  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneCountryCode, setPhoneCountryCode] = useState("+234");
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");

  // Specialties & location
  const [country, setCountry] = useState("Nigeria");
  const [state, setState] = useState("");
  const [selectedZones, setSelectedZones] = useState<string[]>([]);
  const [specialties, setSpecialties] = useState<string[]>([]);

  // Uploads & security verification
  const [photos, setPhotos] = useState<Array<{ url: string; fileName: string }>>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [idDocumentType, setIdDocumentType] = useState(ID_DOC_TYPES[0]);
  const [idDocumentUrl, setIdDocumentUrl] = useState("");
  const [idDocumentName, setIdDocumentName] = useState("");
  const [uploadingId, setUploadingId] = useState(false);
  const [idNumber, setIdNumber] = useState("");
  const [countryVerificationValue, setCountryVerificationValue] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [residentialAddress, setResidentialAddress] = useState("");
  const [certificationUrl, setCertificationUrl] = useState("");
  const [certificationName, setCertificationName] = useState("");
  const [uploadingCert, setUploadingCert] = useState(false);
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [backgroundConsent, setBackgroundConsent] = useState(false);

  // Payout
  const [payoutSchedule, setPayoutSchedule] = useState<"DAILY" | "WEEKLY" | "MONTHLY">("WEEKLY");

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const idInputRef = useRef<HTMLInputElement | null>(null);
  const certInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    fetch(`/api/public/spa/${encodeURIComponent(slug)}/apply`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setUnavailableMessage(
            data.error ||
              "Specialist applications are only available for Mobile Spa properties.",
          );
          return;
        }
        if (Array.isArray(data.zones)) setZones(data.zones);
        if (Array.isArray(data.specialties)) setSpecialtyOptions(data.specialties);
        if (data.visitorCountry) {
          const code = String(data.visitorCountry).toUpperCase();
          setVisitorCountry(code);
          const match = COUNTRY_OPTIONS.find((c) => c.code === code);
          if (match) {
            setCountry(match.name);
            setPhoneCountryCode(match.dial);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUnavailableMessage("Unable to load the application form right now.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const activeCountryMeta = useMemo(
    () =>
      COUNTRY_OPTIONS.find(
        (c) => c.name.toLowerCase() === country.trim().toLowerCase(),
      ) ?? null,
    [country],
  );

  const countryFilterInput = country.trim() || visitorCountry;
  const scopedZones = useMemo(() => {
    const normalized: SpaDeliveryZone[] = zones.map((z) => ({
      id: z.id,
      name: z.name,
      deliveryFee: 0,
      matchKeywords: [],
      postalCodes: [],
      isActive: true,
      scope: "BOTH",
      country: z.country ?? null,
      city: z.city ?? null,
    }));
    return filterZonesByVisitorCountry(normalized, countryFilterInput);
  }, [zones, countryFilterInput]);

  const visibleZones =
    !showAllCountries && scopedZones.isFiltered ? scopedZones.zones : zones;

  function toggleItem(list: string[], value: string, setter: (next: string[]) => void) {
    setter(list.includes(value) ? list.filter((i) => i !== value) : [...list, value]);
  }

  async function uploadSingleFile(
    file: File,
    kind: "PHOTO" | "ID_DOCUMENT" | "CERTIFICATION",
  ): Promise<{ url: string; fileName: string }> {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("kind", kind);
    const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/apply/upload`, {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) {
      throw new Error(data.error || "Upload failed. Please try another file.");
    }
    return { url: String(data.url), fileName: String(data.fileName || file.name) };
  }

  async function handlePhotosSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setError(null);
    const remainingSlots = 5 - photos.length;
    if (remainingSlots <= 0) {
      setError("You can upload a maximum of 5 photos.");
      return;
    }
    const batch = files.slice(0, remainingSlots);
    setUploadingPhoto(true);
    try {
      const uploaded: Array<{ url: string; fileName: string }> = [];
      for (const f of batch) {
        uploaded.push(await uploadSingleFile(f, "PHOTO"));
      }
      setPhotos((prev) => [...prev, ...uploaded].slice(0, 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload photo.");
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  }

  async function handleIdSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingId(true);
    try {
      const res = await uploadSingleFile(file, "ID_DOCUMENT");
      setIdDocumentUrl(res.url);
      setIdDocumentName(res.fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload ID document.");
    } finally {
      setUploadingId(false);
      if (idInputRef.current) idInputRef.current.value = "";
    }
  }

  async function handleCertSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingCert(true);
    try {
      const res = await uploadSingleFile(file, "CERTIFICATION");
      setCertificationUrl(res.url);
      setCertificationName(res.fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload certification.");
    } finally {
      setUploadingCert(false);
      if (certInputRef.current) certInputRef.current.value = "";
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!firstName.trim() || !lastName.trim()) {
      setError("Please enter your first name and last name.");
      return;
    }
    if (photos.length < 2) {
      setError("Please upload at least 2 clear photos of yourself (maximum 5).");
      return;
    }
    if (specialties.length === 0) {
      setError("Please select at least one specialty.");
      return;
    }
    if (zones.length > 0 && selectedZones.length === 0) {
      setError("Please select at least one service city / zone you can travel to.");
      return;
    }
    if (!idDocumentUrl) {
      setError("Uploading a valid government ID is required to apply.");
      return;
    }
    if (!emergencyContactName.trim() || !emergencyContactPhone.trim()) {
      setError("Please provide an emergency contact name and phone number.");
      return;
    }
    if (!backgroundConsent) {
      setError("Please confirm the identity and safety verification declaration.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          middleName: middleName.trim() || null,
          lastName: lastName.trim(),
          email: email.trim(),
          phoneCountryCode,
          phone: phone.trim(),
          country: country.trim() || "Nigeria",
          state: state.trim() || null,
          requestedZoneIds: selectedZones,
          specialties,
          payoutSchedule,
          bio: bio.trim() || null,
          certificationUrl: certificationUrl || null,
          portfolioUrl: portfolioUrl.trim() || null,
          idDocumentType,
          idDocumentUrl,
          idNumber: idNumber.trim() || null,
          photos: photos.map((p) => p.url),
          emergencyContactName: emergencyContactName.trim(),
          emergencyContactPhone: emergencyContactPhone.trim(),
          residentialAddress: residentialAddress.trim() || null,
          countryVerificationField:
            activeCountryMeta?.securityLabel || "Government Verification Reference",
          countryVerificationValue: countryVerificationValue.trim() || null,
          backgroundConsent,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not submit your application. Please try again.");
        return;
      }
      setSubmitted(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError("Network error while submitting. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const backHref = spaPortalHref(slug, "/apply", { location: locationCode });

  return (
    <SpaPortalShell
      slug={slug}
      spa={spa}
      locationCode={locationCode}
      locations={locations}
      activeNav="HOME"
      pageEyebrow="Careers & Partners"
      pageTitle="Join Our Team"
      portalData={null}
      cart={[]}
    >
      <div className="mx-auto max-w-2xl space-y-5 pb-8 sm:space-y-6">
        {/* ── Hero Banner ──────────────────────────────────────────── */}
        <section className="spa-ink-panel spa-rise p-5 sm:p-8">
          <span className="spa-eyebrow text-[#e5cfa4]">Mobile Specialist Network</span>
          <h1 className="spa-display mt-1.5 text-3xl font-semibold leading-tight text-white sm:text-4xl">
            Join {spa.name}.
          </h1>
          <p className="mt-2 max-w-xl text-xs leading-relaxed text-white/80 sm:text-sm">
            Work inside the city zone you choose, deliver luxury home and hotel visits, and receive verified commission payouts directly to your bank account.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium text-white/90">
              <IconCheck className="h-3.5 w-3.5 text-[#e5cfa4]" /> Choose your city zone
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium text-white/90">
              <IconSparkle className="h-3.5 w-3.5 text-[#e5cfa4]" /> Flexible schedule
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium text-white/90">
              <IconShield className="h-3.5 w-3.5 text-[#e5cfa4]" /> Verified &amp; safe
            </span>
          </div>
        </section>

        {loading ? (
          <section className="spa-surface p-6 text-center text-sm text-[color:var(--muted)]">
            Loading application form…
          </section>
        ) : unavailableMessage ? (
          <section className="spa-surface spa-rise space-y-3 p-6 text-center sm:p-8">
            <span className="spa-eyebrow justify-center text-[#8a6a2a]">
              Not Accepting Applications
            </span>
            <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">
              Applications unavailable
            </h2>
            <p className="mx-auto max-w-md text-xs leading-relaxed text-[color:var(--muted)] sm:text-sm">
              {unavailableMessage}
            </p>
            <div className="pt-2">
              <Link href={backHref} className="spa-button spa-button-ink spa-button-sm">
                Return to {spa.name}
              </Link>
            </div>
          </section>
        ) : submitted ? (
          <section className="spa-surface spa-rise overflow-hidden">
            <div className="spa-ink-panel rounded-none border-0 p-6 text-center sm:p-8">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-white/10 text-[#ead8b5]">
                <IconCheck className="h-6 w-6" />
              </span>
              <span className="spa-eyebrow mt-4 justify-center text-[#e5cfa4]">
                Application received
              </span>
              <h2 className="spa-display mt-1.5 text-3xl font-semibold text-white">
                Thank you, {firstName || "Specialist"}.
              </h2>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-white/80 sm:text-sm">
                Our verification team will review your ID, photos, and selected city zone(s), then email{" "}
                <strong className="text-white">{email}</strong> once approved.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2.5 p-5 sm:p-6">
              <Link href={backHref} className="spa-button spa-button-brand">
                Back to {spa.name}
              </Link>
            </div>
          </section>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4 sm:space-y-5">
            {/* Step 1: Personal Details & Photos */}
            <section className="spa-surface spa-rise space-y-4 p-5 sm:p-6">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Step 1</span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                  Personal details &amp; photos
                </h2>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="spa-label" htmlFor="apply-first">
                    First name *
                  </label>
                  <input
                    id="apply-first"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Amaka"
                    className="spa-field"
                  />
                </div>
                <div>
                  <label className="spa-label" htmlFor="apply-middle">
                    Middle name
                  </label>
                  <input
                    id="apply-middle"
                    value={middleName}
                    onChange={(e) => setMiddleName(e.target.value)}
                    placeholder="Optional"
                    className="spa-field"
                  />
                </div>
                <div>
                  <label className="spa-label" htmlFor="apply-last">
                    Last name *
                  </label>
                  <input
                    id="apply-last"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Okafor"
                    className="spa-field"
                  />
                </div>
              </div>

              <div>
                <label className="spa-label" htmlFor="apply-email">
                  Email address *
                </label>
                <input
                  id="apply-email"
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="spa-field"
                />
              </div>

              <div>
                <label className="spa-label" htmlFor="apply-phone">
                  Phone / WhatsApp *
                </label>
                <div className="grid grid-cols-[120px_1fr] gap-2">
                  <select
                    aria-label="Country dial code"
                    value={phoneCountryCode}
                    onChange={(e) => setPhoneCountryCode(e.target.value)}
                    className="spa-field px-2 text-xs"
                  >
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={`${c.code}-${c.dial}`} value={c.dial}>
                        {c.code} {c.dial}
                      </option>
                    ))}
                  </select>
                  <input
                    id="apply-phone"
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="801 234 5678"
                    className="spa-field min-w-0"
                  />
                </div>
              </div>

              {/* Multi-photo upload (min 2, max 5) */}
              <div className="space-y-2 border-t border-[color:var(--line)] pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="spa-label mb-0">
                    Your photos * (min 2, max 5)
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      photos.length >= 2
                        ? "text-[#1a6847]"
                        : "text-[color:var(--muted)]"
                    }`}
                  >
                    {photos.length} / 5 uploaded
                  </span>
                </div>
                <p className="text-[11px] text-[color:var(--muted)]">
                  Upload clear recent photos of yourself (no heavy filters) so clients can recognize their specialist on arrival.
                </p>

                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handlePhotosSelected}
                  className="hidden"
                />

                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {photos.map((photo, idx) => (
                    <div
                      key={photo.url}
                      className="relative aspect-square overflow-hidden rounded-2xl border border-[color:var(--line-strong)] bg-[#f4efe4]"
                    >
                      <img
                        src={photo.url}
                        alt={`Applicant photo ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`Remove photo ${idx + 1}`}
                        onClick={() =>
                          setPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"
                      >
                        <IconX className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  {photos.length < 5 && (
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-[color:var(--line-strong)] bg-white p-2 text-center text-[11px] font-semibold text-[color:var(--brand-text)] transition hover:border-[color:var(--brand-deep)] hover:bg-[color:var(--brand-soft)] disabled:opacity-50"
                    >
                      <span>{uploadingPhoto ? "Uploading…" : "+ Add photo"}</span>
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="spa-label" htmlFor="apply-bio">
                  Short bio / experience (optional)
                </label>
                <textarea
                  id="apply-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Years of experience, signature treatments, or brands you work with."
                  className="spa-field min-h-[80px] py-2.5"
                />
              </div>
            </section>

            {/* Step 2: Specialties & Service Zones */}
            <section className="spa-surface spa-rise space-y-4 p-5 sm:p-6">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Step 2</span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                  Specialties &amp; service zones
                </h2>
                <p className="mt-0.5 text-xs text-[color:var(--muted)]">
                  Loaded directly from {spa.name}&apos;s active service menu. Only bookings inside your chosen city zone(s) will be assigned to you.
                </p>
              </div>

              <div>
                <div className="spa-label">Select your specialties *</div>
                <div className="flex flex-wrap gap-2">
                  {specialtyOptions.map((spec) => {
                    const active = specialties.includes(spec);
                    return (
                      <button
                        key={spec}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleItem(specialties, spec, setSpecialties)}
                        className={`spa-pill text-xs ${active ? "spa-pill-active" : ""}`}
                      >
                        {spec}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="spa-label" htmlFor="apply-country">
                    Country *
                  </label>
                  <select
                    id="apply-country"
                    value={country}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCountry(next);
                      const meta = COUNTRY_OPTIONS.find((c) => c.name === next);
                      if (meta) setPhoneCountryCode(meta.dial);
                    }}
                    className="spa-field text-xs"
                  >
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c.code} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="spa-label" htmlFor="apply-state">
                    State / Region
                  </label>
                  <input
                    id="apply-state"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    placeholder="e.g. FCT Abuja, Lagos, Gauteng"
                    className="spa-field"
                  />
                </div>
              </div>

              {zones.length > 0 && (
                <div className="space-y-2 border-t border-[color:var(--line)] pt-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="spa-label mb-0">
                      Preferred city zone(s) *
                      {!showAllCountries && scopedZones.matchedCountry
                        ? ` (${scopedZones.matchedCountry})`
                        : ""}
                    </span>
                    {scopedZones.isFiltered && zones.length > scopedZones.zones.length && (
                      <button
                        type="button"
                        onClick={() => setShowAllCountries((v) => !v)}
                        className="text-[11px] font-semibold text-[color:var(--brand-text)] underline underline-offset-2"
                      >
                        {showAllCountries
                          ? `Only ${scopedZones.matchedCountry}`
                          : "Show all countries"}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {visibleZones.map((z) => {
                      const active = selectedZones.includes(z.id);
                      return (
                        <button
                          key={z.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleItem(selectedZones, z.id, setSelectedZones)}
                          className={`spa-pill text-xs ${active ? "spa-pill-active" : ""}`}
                        >
                          {z.name}
                        </button>
                      );
                    })}
                  </div>
                  {selectedZones.length > 0 && (
                    <p className="text-[11px] font-medium text-[color:var(--brand-text)]">
                      {selectedZones.length} zone{selectedZones.length === 1 ? "" : "s"} selected
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Step 3: Identity & Country Security Verification */}
            <section className="spa-surface spa-rise space-y-4 p-5 sm:p-6">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Step 3</span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                  Identity &amp; security verification
                </h2>
                <p className="mt-0.5 text-xs text-[color:var(--muted)]">
                  Your ID and verification details are stored privately and reviewed strictly by our vetting team to keep clients and specialists safe.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="spa-label" htmlFor="apply-id-type">
                    Valid ID type *
                  </label>
                  <select
                    id="apply-id-type"
                    value={idDocumentType}
                    onChange={(e) => setIdDocumentType(e.target.value)}
                    className="spa-field text-xs"
                  >
                    {ID_DOC_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="spa-label" htmlFor="apply-id-num">
                    ID document number (optional)
                  </label>
                  <input
                    id="apply-id-num"
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    placeholder="Passport / ID number"
                    className="spa-field"
                  />
                </div>
              </div>

              {/* Compulsory Valid ID Upload */}
              <div>
                <span className="spa-label">Upload valid ID * (JPG, PNG, WebP, or PDF)</span>
                <input
                  ref={idInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleIdSelected}
                  className="hidden"
                />
                {idDocumentUrl ? (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#b9dec9] bg-[#eef7f1] px-3.5 py-2.5 text-xs text-[#1a6847]">
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <IconCheck className="h-4 w-4 shrink-0" />
                      <span className="truncate">{idDocumentName || "ID uploaded"}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => idInputRef.current?.click()}
                      className="shrink-0 font-semibold underline"
                    >
                      Replace
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploadingId}
                    onClick={() => idInputRef.current?.click()}
                    className="flex w-full items-center justify-center rounded-2xl border border-dashed border-[color:var(--line-strong)] bg-white px-4 py-3 text-xs font-semibold text-[color:var(--brand-text)] transition hover:border-[color:var(--brand-deep)] hover:bg-[color:var(--brand-soft)] disabled:opacity-50"
                  >
                    {uploadingId ? "Uploading ID…" : "+ Upload valid government ID (required)"}
                  </button>
                )}
              </div>

              {/* Country-specific security verification */}
              <div>
                <label className="spa-label" htmlFor="apply-country-kyc">
                  {activeCountryMeta?.securityLabel || "Country verification reference"}
                </label>
                <input
                  id="apply-country-kyc"
                  value={countryVerificationValue}
                  onChange={(e) => setCountryVerificationValue(e.target.value)}
                  placeholder={
                    activeCountryMeta?.securityPlaceholder ||
                    "National ID / background check reference"
                  }
                  className="spa-field"
                />
              </div>

              {/* Emergency contact */}
              <div className="grid gap-3 border-t border-[color:var(--line)] pt-3.5 sm:grid-cols-2">
                <div>
                  <label className="spa-label" htmlFor="apply-emg-name">
                    Emergency contact name *
                  </label>
                  <input
                    id="apply-emg-name"
                    required
                    value={emergencyContactName}
                    onChange={(e) => setEmergencyContactName(e.target.value)}
                    placeholder="Full name (family / next of kin)"
                    className="spa-field"
                  />
                </div>
                <div>
                  <label className="spa-label" htmlFor="apply-emg-phone">
                    Emergency contact phone *
                  </label>
                  <input
                    id="apply-emg-phone"
                    required
                    type="tel"
                    value={emergencyContactPhone}
                    onChange={(e) => setEmergencyContactPhone(e.target.value)}
                    placeholder="+234 800 000 0000"
                    className="spa-field"
                  />
                </div>
              </div>

              <div>
                <label className="spa-label" htmlFor="apply-addr">
                  Residential area / street address (private, optional)
                </label>
                <input
                  id="apply-addr"
                  value={residentialAddress}
                  onChange={(e) => setResidentialAddress(e.target.value)}
                  placeholder="Kept private — used only for vetting & safety"
                  className="spa-field"
                />
              </div>

              {/* Optional Certification Upload */}
              <div className="space-y-2 border-t border-[color:var(--line)] pt-3.5">
                <span className="spa-label">
                  Upload certification / training proof (optional)
                </span>
                <input
                  ref={certInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleCertSelected}
                  className="hidden"
                />
                {certificationUrl ? (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#b9dec9] bg-[#eef7f1] px-3.5 py-2.5 text-xs text-[#1a6847]">
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <IconCheck className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {certificationName || "Certification uploaded"}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => certInputRef.current?.click()}
                      className="shrink-0 font-semibold underline"
                    >
                      Replace
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploadingCert}
                    onClick={() => certInputRef.current?.click()}
                    className="flex w-full items-center justify-center rounded-2xl border border-dashed border-[color:var(--line-strong)] bg-white px-4 py-3 text-xs font-semibold text-[color:var(--ink-2)] transition hover:border-[color:var(--brand-deep)] disabled:opacity-50"
                  >
                    {uploadingCert
                      ? "Uploading certification…"
                      : "+ Upload certificate (JPG, PNG, WebP, or PDF)"}
                  </button>
                )}

                <div>
                  <label className="spa-label" htmlFor="apply-portfolio">
                    Portfolio / Instagram link (optional)
                  </label>
                  <input
                    id="apply-portfolio"
                    type="url"
                    value={portfolioUrl}
                    onChange={(e) => setPortfolioUrl(e.target.value)}
                    placeholder="https://instagram.com/yourwork"
                    className="spa-field"
                  />
                </div>
              </div>
            </section>

            {/* Step 4: Payouts & Declaration */}
            <section className="spa-surface spa-rise space-y-4 p-5 sm:p-6">
              <div>
                <span className="spa-eyebrow text-[color:var(--champagne)]">Step 4</span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                  Payout schedule &amp; submit
                </h2>
              </div>

              <div>
                <div className="spa-label">Preferred commission payout</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {PAYOUT_OPTIONS.map((opt) => {
                    const active = payoutSchedule === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPayoutSchedule(opt.value)}
                        className={`flex flex-col items-start rounded-2xl border p-3 text-left transition ${
                          active
                            ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                            : "border-[color:var(--line-strong)] bg-white text-[color:var(--ink-2)] hover:border-[color:var(--champagne)]"
                        }`}
                      >
                        <span className="text-xs font-bold">{opt.label}</span>
                        <span className="mt-0.5 text-[11px] opacity-80">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[color:var(--line)] bg-[#faf7f1] p-3.5 text-xs leading-relaxed text-[color:var(--ink-2)]">
                <input
                  type="checkbox"
                  checked={backgroundConsent}
                  onChange={(e) => setBackgroundConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[color:var(--brand-deep)]"
                />
                <span>
                  I confirm that the photos, ID, and details I provided are accurate and genuine, and I consent to identity and safety verification for mobile home/hotel service visits. *
                </span>
              </label>

              {error && (
                <div className="rounded-2xl border border-[#e6b9b4] bg-[#fdf2f0] px-4 py-3 text-xs font-medium text-[#8b2c20]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || uploadingPhoto || uploadingId || uploadingCert}
                className="spa-button spa-button-brand w-full py-3.5 text-sm"
              >
                {submitting ? "Submitting application…" : "Submit application"}
                {!submitting && <IconChevronRight className="h-4 w-4" />}
              </button>
            </section>
          </form>
        )}
      </div>
    </SpaPortalShell>
  );
}
