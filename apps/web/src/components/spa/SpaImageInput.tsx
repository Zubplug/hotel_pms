'use client';

import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

async function compressImageToDataUrl(file: File, maxDim = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Unable to process image'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function SpaImageInput(props: {
  label?: string;
  value: string;
  onChange: (nextUrl: string) => void;
}) {
  const { isDesktopMode } = useLodgeCoreProvider();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});
  const displaySrc = (props.value && previewMap[props.value]) || props.value;

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Please pick an image under 5 MB');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/v1/spa/upload', { method: 'POST', body: formData });
      if (res.ok) {
        const json = await res.json();
        if (json?.url) {
          const canonical = String(json.url);
          if (json?.previewUrl) {
            setPreviewMap((prev) => ({ ...prev, [canonical]: String(json.previewUrl) }));
          }
          setImgFailed((prev) => ({ ...prev, [canonical]: false }));
          props.onChange(canonical);
          toast.success('Image uploaded');
          return;
        }
      }
      if (isDesktopMode || !navigator.onLine) {
        const dataUrl = await compressImageToDataUrl(file);
        props.onChange(dataUrl);
        toast.success('Image cached offline');
        return;
      }
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'Image upload failed');
    } catch (err) {
      if (isDesktopMode) {
        try {
          const dataUrl = await compressImageToDataUrl(file);
          props.onChange(dataUrl);
          toast.success('Image cached for offline POS');
          return;
        } catch {
          // fall through to toast error
        }
      }
      toast.error(err instanceof Error ? err.message : 'Unable to attach image');
    } finally {
      setUploading(false);
    }
  }

  const hasValue = Boolean(props.value);
  const previewBroken = hasValue && Boolean(imgFailed[displaySrc]);

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-300">
        {props.label || 'Photo / Display Image (POS & Storefront)'}
      </label>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.08] bg-[#08101c]/90 p-3">
        {hasValue && !previewBroken ? (
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#0c1624]">
            <img
              src={displaySrc}
              alt="Uploaded preview"
              onError={() => setImgFailed((prev) => ({ ...prev, [displaySrc]: true }))}
              className="h-full w-full object-cover object-top"
            />
          </div>
        ) : (
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#0c1624] text-slate-500">
            <ImagePlus className="h-5 w-5" />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-xs font-medium text-slate-200">
            {previewBroken
              ? 'Current photo could not be loaded'
              : hasValue
                ? 'Photo ready'
                : 'No photo uploaded'}
          </p>
          <p className="text-[11px] text-slate-400">
            {previewBroken
              ? 'Upload a new PNG, JPG, WebP, or SVG image.'
              : 'PNG, JPG, WebP, or SVG · Max 5 MB'}
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white transition hover:bg-white/[0.12] disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" />
            )}
            {uploading ? 'Uploading…' : hasValue ? 'Change Photo' : 'Upload Photo'}
          </button>

          {hasValue && (
            <button
              type="button"
              disabled={uploading}
              onClick={() => props.onChange('')}
              aria-label="Remove image"
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-rose-500/25 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
