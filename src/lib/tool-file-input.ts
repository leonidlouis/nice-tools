'use client';

import { useEffect, useEffectEvent } from 'react';
import { usePathname } from 'next/navigation';

const destinations = {
  pdf: ['pdf-compress', 'pdf-studio', 'pdf-to-images', 'pdf-redact'],
  image: ['image-compress', 'image-resize', 'image-convert', 'share-check'],
  video: ['video-compress', 'video-resize', 'video-inspector'],
  audio: ['audio-converter', 'audio-inspector'],
  zip: ['zip-tool', 'zip-browser'],
  csv: ['csv-studio', 'csv-chart'],
  markdown: ['markdown-editor', 'markdown-preview'],
  encrypted: ['decrypt-file'],
  other: ['file-inspector', 'hex-viewer', 'encrypt-file'],
};

export function compatibleTools(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (file.type === 'application/pdf' || extension === 'pdf') return destinations.pdf;
  if (file.type.startsWith('image/') || /^(avif|heic|heif|svg|jpeg|jpg|png|webp|bmp|gif)$/.test(extension)) return destinations.image;
  if (file.type.startsWith('video/') || /^(mp4|mov|webm|mkv|avi)$/.test(extension)) return destinations.video;
  if (file.type.startsWith('audio/') || /^(mp3|ogg|wav|m4a|flac|aac)$/.test(extension)) return destinations.audio;
  if (file.type === 'application/zip' || extension === 'zip') return destinations.zip;
  if (/^(csv|tsv)$/.test(extension) || file.type === 'text/csv') return destinations.csv;
  if (/^(md|markdown|mdown)$/.test(extension) || file.type === 'text/markdown') return destinations.markdown;
  if (extension === 'ntenc') return destinations.encrypted;
  return destinations.other;
}

let pending: { path: string; file: File; timeout: ReturnType<typeof setTimeout> } | null = null;

export function passFileToTool(path: string, file: File) {
  if (pending) clearTimeout(pending.timeout);
  pending = { path, file, timeout: setTimeout(() => { pending = null; }, 60_000) };
}

function takeFileForTool(path: string) {
  if (!pending || pending.path !== path) return;
  const { file, timeout } = pending;
  clearTimeout(timeout);
  pending = null;
  return file;
}

export function useToolFile(receive: (file: File) => void, enabled = true) {
  const path = usePathname();
  const acceptFile = useEffectEvent(receive);
  useEffect(() => {
    if (!enabled) return;
    const file = takeFileForTool(path);
    if (file) acceptFile(file);
  }, [enabled, path]);
}
