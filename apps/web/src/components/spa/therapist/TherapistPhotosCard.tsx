'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  AlertCircle,
  Upload,
  Trash2,
  Star,
  Loader2,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';

type PhotoPayload = {
  approved: string[];
  pending: string[] | null;
  pendingSubmittedAt: string | null;
  pendingRejectedReason: string | null;
};

const MAX_PHOTOS = 5;

export function TherapistPhotosCard() {
  const [loading, setLoading] = useState(true);
  const [approved, setApproved] = useState<string[]>([]);
  const [pending, setPending] = useState<string[] | null>(null);
  const [pendingSubmittedAt, setPendingSubmittedAt] = useState<string | null>(null);
  const [rejectedReason, setRejectedReason] = useState<string | null>(null);
  const [draftPhotos, setDraftPhotos] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function loadPhotos() {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/photos', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as PhotoPayload;
      const nextApproved = Array.isArray(json.approved) ? json.approved : [];
      const nextPending = Array.isArray(json.pending) && json.pending.length > 0 ? json.pending : null;
      setApproved(nextApproved);
      setPending(nextPending);
      setPendingSubmittedAt(json.pendingSubmittedAt ?? null);
      setRejectedReason(json.pendingRejectedReason ?? null);
      setDraftPhotos(nextPending ?? nextApproved);
      setDirty(false);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPhotos();
  }, []);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = MAX_PHOTOS - draftPhotos.length;
    if (remaining <= 0) {
      toast.error(`You can upload up to ${MAX_PHOTOS} profile photos.`);
      return;
    }

    const toUpload = files.slice(0, remaining);
    if (files.length > remaining) {
      toast.info(`Only the first ${remaining} photo(s) will be added (max ${MAX_PHOTOS}).`);
    }

    setUploading(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of toUpload) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          toast.error(`${file.name}: must be JPG, PNG, or WebP.`);
          continue;
        }
        if (file.size > 5 * 1024 * 1024) {
          toast.error(`${file.name}: must be 5 MB or smaller.`);
          continue;
        }
        const formData = new FormData();
        formData.append('file', file);
        const res = await fetch('/api/v1/spa/therapist/photos', {
          method: 'POST',
          body: formData,
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.url) {
          toast.error(json.error || `Failed to upload ${file.name}`);
          continue;
        }
        uploadedUrls.push(String(json.url));
      }
      if (uploadedUrls.length > 0) {
        setDraftPhotos((prev) => [...prev, ...uploadedUrls].slice(0, MAX_PHOTOS));
        setDirty(true);
        toast.success(`${uploadedUrls.length} photo(s) uploaded. Submit for admin approval to publish.`);
      }
    } finally {
      setUploading(false);
    }
  }

  function removeDraftPhoto(index: number) {
    setDraftPhotos((prev) => prev.filter((_, i) => i !== index));
    setDirty(true);
  }

  function makeCoverPhoto(index: number) {
    if (index === 0) return;
    setDraftPhotos((prev) => {
      const next = [...prev];
      const [chosen] = next.splice(index, 1);
      if (chosen) next.unshift(chosen);
      return next;
    });
    setDirty(true);
  }

  async function submitForApproval() {
    if (draftPhotos.length === 0) {
      toast.error('Please keep at least 1 profile photo.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/photos', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photos: draftPhotos.slice(0, MAX_PHOTOS) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not submit photos for approval.');
        return;
      }
      setPending(json.pending ?? draftPhotos);
      setPendingSubmittedAt(json.pendingSubmittedAt ?? new Date().toISOString());
      setRejectedReason(null);
      setDirty(false);
      toast.success(json.message || 'Photos submitted for admin approval.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Camera className="h-4 w-4 text-[#d894a3]" />
            Profile Photos (Up to {MAX_PHOTOS})
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Upload or update up to 5 photos shown on the online booking portal. All changes require admin approval before going live.
          </p>
        </div>
        <button
          type="button"
          disabled={uploading || draftPhotos.length >= MAX_PHOTOS || loading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {uploading ? 'Uploading…' : `Add Photo (${draftPhotos.length}/${MAX_PHOTOS})`}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={handleFileSelect}
        />
      </div>

      {loading ? (
        <p className="text-xs text-slate-400">Loading your photos…</p>
      ) : (
        <>
          {pending && pending.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <p className="font-semibold">Awaiting admin approval</p>
                <p className="mt-0.5 text-amber-200/80">
                  Submitted {pendingSubmittedAt ? new Date(pendingSubmittedAt).toLocaleString() : 'recently'}. Your current live photos remain visible to clients until an admin approves this update.
                </p>
              </div>
            </div>
          )}

          {rejectedReason && !pending && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <div>
                <p className="font-semibold">Last photo update was rejected</p>
                <p className="mt-0.5 text-rose-200/90">{rejectedReason}</p>
              </div>
            </div>
          )}

          {/* Draft / Editable Gallery */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-300">
              <span>{pending ? 'Submitted / Draft Gallery' : 'Your Photos'}</span>
              {dirty && <span className="text-amber-300">Unsaved changes — submit for approval</span>}
            </div>
            {draftPhotos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-[#08111e] p-6 text-center text-xs text-slate-400">
                No photos uploaded yet. Add 1 to 5 clear, professional photos (JPG, PNG, or WebP, max 5 MB each).
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                {draftPhotos.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="group relative overflow-hidden rounded-xl border border-white/10 bg-[#08111e]"
                  >
                    <div className="aspect-[4/5] w-full overflow-hidden">
                      <img
                        src={url}
                        alt={`Profile photo ${idx + 1}`}
                        className="h-full w-full object-cover object-top"
                      />
                    </div>
                    {idx === 0 && (
                      <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2 py-0.5 text-[9px] font-bold uppercase text-slate-950">
                        <Star className="h-2.5 w-2.5 fill-current" /> Cover
                      </span>
                    )}
                    <div className="flex items-center justify-between gap-1 border-t border-white/10 bg-[#07101c]/95 px-2 py-1.5">
                      {idx > 0 ? (
                        <button
                          type="button"
                          onClick={() => makeCoverPhoto(idx)}
                          className="text-[10px] font-medium text-cyan-300 hover:text-cyan-200"
                        >
                          Make cover
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-500">Primary</span>
                      )}
                      <button
                        type="button"
                        onClick={() => removeDraftPhoto(idx)}
                        aria-label="Remove photo"
                        className="text-rose-300 hover:text-rose-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Currently live on portal: <strong className="text-slate-200">{approved.length}</strong> photo(s)
            </div>
            <div className="flex items-center gap-2">
              {dirty && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftPhotos(pending ?? approved);
                    setDirty(false);
                  }}
                  className="h-9 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-300 hover:text-white"
                >
                  Reset
                </button>
              )}
              <button
                type="button"
                disabled={submitting || uploading || !dirty || draftPhotos.length === 0}
                onClick={submitForApproval}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#d894a3] px-4 text-xs font-bold text-[#140a0e] transition hover:bg-[#e5a8b6] disabled:opacity-45"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                {submitting ? 'Submitting…' : 'Submit for Admin Approval'}
              </button>
            </div>
          </div>

          {/* Current live photos strip when pending changes exist */}
          {pending && approved.length > 0 && (
            <div className="space-y-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3">
              <p className="text-[11px] font-medium text-slate-400">Currently Live Photos (unchanged until approved)</p>
              <div className="flex flex-wrap gap-2">
                {approved.map((url, idx) => (
                  <img
                    key={`live-${url}-${idx}`}
                    src={url}
                    alt={`Live photo ${idx + 1}`}
                    className="h-14 w-12 rounded-lg border border-white/10 object-cover object-top"
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
