'use client';

import { useCallback, useState } from 'react';
import { Upload, Video, FileVideo } from 'lucide-react';
import { isValidVideoFile } from '@/lib/video-conversion';
import { SUPPORTED_VIDEO_EXTENSIONS } from '@/types/video-conversion';

interface VideoDropZoneProps {
    onFilesAdded: (files: File[]) => void;
    disabled?: boolean;
}

export function VideoDropZone({ onFilesAdded, disabled }: VideoDropZoneProps) {
    const [isDragActive, setIsDragActive] = useState(false);

    const handleDragEnter = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!disabled) setIsDragActive(true);
    }, [disabled]);

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragActive(false);
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
    }, []);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragActive(false);

        if (disabled) return;

        const droppedFiles = Array.from(e.dataTransfer.files);
        const validFiles = droppedFiles.filter(isValidVideoFile);

        if (validFiles.length > 0) {
            onFilesAdded(validFiles);
        }
    }, [onFilesAdded, disabled]);

    const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
        const validFiles = selectedFiles.filter(isValidVideoFile);

        if (validFiles.length > 0) {
            onFilesAdded(validFiles);
        }

        // Reset input so same file can be selected again
        e.target.value = '';
    }, [onFilesAdded]);

    return (
        <div
            role="region"
            aria-label="Video upload area"
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            className={`rounded-lg border-[1.5px] border-frame bg-chassis p-2 text-on-chassis shadow-plate-sm ${disabled ? 'opacity-50' : ''}`}
        >
            <div
                className={`
        relative flex flex-col items-center justify-center rounded-md
        min-h-[180px] sm:min-h-[240px] md:min-h-[280px] border-2 border-dashed
        transition-colors duration-200
        focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-chassis
        ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}
        ${isDragActive
                    ? 'border-primary bg-primary/10'
                    : 'border-chassis-border bg-chassis-2 hover:border-on-chassis-muted'
                }
      `}
            >
            <label htmlFor="video-upload-input" className="sr-only">
                Select videos to convert
            </label>
            <input
                id="video-upload-input"
                type="file"
                multiple
                accept={SUPPORTED_VIDEO_EXTENSIONS.join(',')}
                onChange={handleFileInput}
                disabled={disabled}
                aria-label="Select videos to convert"
                aria-describedby="video-upload-instructions"
                className={`absolute inset-0 w-full h-full opacity-0 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
            />

            <div className="pointer-events-none flex flex-col items-center gap-3 p-5 text-center sm:p-6">
                <div className={`grid size-11 place-items-center rounded-md border-[1.5px] transition-colors duration-200 ${isDragActive ? 'border-primary bg-primary text-primary-foreground' : 'border-chassis-border bg-chassis text-on-chassis'}`}>
                    {isDragActive ? (
                        <FileVideo className="size-5" />
                    ) : (
                        <Upload className="size-5" />
                    )}
                </div>

                <div>
                    <h3 className="font-heading text-base font-bold sm:text-lg">
                        {isDragActive ? 'Drop videos here' : 'Drag & drop videos'}
                    </h3>
                    <p className="text-sm text-on-chassis-muted">
                        or <span className="font-semibold text-on-chassis underline underline-offset-2">tap to browse files</span>
                    </p>
                </div>

                <p id="video-upload-instructions" className="font-mono text-xs text-on-chassis-muted">
                    Supports MP4, WebM, MOV, AVI, MKV
                </p>
            </div>
            </div>
        </div>
    );
}
