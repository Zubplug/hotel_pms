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

  return (
    <div className="space-y-1.5">
      <label className="block text-xs text-slate-400">{props.label || 'Photo / Display Image (POS & Storefront)'}</label>
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
        {props.value && !imgFailed[displaySrc] ? (
          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#08101c]">
            <img
              src={displaySrc}
              alt="Catalog preview"
              onError={() => setImgFailed((prev) => ({ ...prev, [displaySrc]: true }))}
              className="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={() => props.onChange('')}
              aria-label="Remove image"
              className="absolute right-0.5 top-0.5 rounded-full bg-black/75 p-0.5 text-white hover:bg-rose-600"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#08101c] text-slate-500">
            <ImagePlus className="h-4 w-4" />
          </div>
        )}

        <input
          type="text"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder="Paste image URL or upload…"
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
        />

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
          {uploading ? 'Uploading…' : 'Upload'}
        </button>
      </div>
    </div>
  );
}
