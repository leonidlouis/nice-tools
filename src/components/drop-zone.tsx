'use client';

import { useCallback, useState } from 'react';
import { Upload, ImageIcon } from 'lucide-react';
import { isValidImageFile, SUPPORTED_EXTENSIONS } from '@/lib/compression';
import { useToolFile } from '@/lib/tool-file-input';

interface DropZoneProps {
    onFilesAdded: (files: File[]) => void;
    disabled?: boolean;
    accept?: string;
    validator?: (file: File) => boolean;
    multiple?: boolean;
    instructionText?: string;
    descriptionText?: string;
    inputId?: string;
    className?: string;
}

export function DropZone({ 
    onFilesAdded, 
    disabled, 
    accept = SUPPORTED_EXTENSIONS.join(','),
    validator = isValidImageFile,
    multiple = true,
    instructionText = "Drag & drop images",
    descriptionText = "Supports JPEG, PNG, WebP, HEIC • as many images as you want",
    inputId = "image-upload-input",
    className = "min-h-[180px] sm:min-h-[240px] md:min-h-[280px]",
}: DropZoneProps) {
    const [isDragActive, setIsDragActive] = useState(false);
    useToolFile(file => { if (validator(file)) onFilesAdded([file]); }, !disabled);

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
        const validFiles = droppedFiles.filter(validator);

        if (validFiles.length > 0) {
            onFilesAdded(validFiles);
        }
    }, [onFilesAdded, disabled, validator]);

    const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
        const validFiles = selectedFiles.filter(validator);

        if (validFiles.length > 0) {
            onFilesAdded(validFiles);
        }

        // Reset input so same file can be selected again
        e.target.value = '';
    }, [onFilesAdded, validator]);

    return (
        <div
            role="region"
            aria-label="File upload area"
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            className={`rounded-lg border-[1.5px] border-frame bg-chassis p-2 text-on-chassis shadow-plate-sm ${disabled ? 'opacity-50' : ''}`}
        >
            <div
                className={`
        relative flex flex-col items-center justify-center rounded-md
        ${className} border-2 border-dashed transition-colors duration-200
        focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-chassis
        ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}
        ${isDragActive
                    ? 'border-primary bg-primary/10'
                    : 'border-chassis-border bg-chassis-2 hover:border-on-chassis-muted'
                }
      `}
            >
                <label htmlFor={inputId} className="sr-only">
                    {instructionText}
                </label>
                <input
                    id={inputId}
                    type="file"
                    multiple={multiple}
                    accept={accept}
                    onChange={handleFileInput}
                    disabled={disabled}
                    aria-label={instructionText}
                    aria-describedby={`${inputId}-instructions`}
                    className={`absolute inset-0 h-full w-full opacity-0 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                />

                <div className="pointer-events-none flex flex-col items-center gap-3 p-5 text-center sm:p-6">
                    <div
                        className={`grid size-11 place-items-center rounded-md border-[1.5px] transition-colors duration-200 ${isDragActive ? 'border-primary bg-primary text-primary-foreground' : 'border-chassis-border bg-chassis text-on-chassis'}`}
                    >
                        {isDragActive ? <ImageIcon className="size-5" /> : <Upload className="size-5" />}
                    </div>

                    <div>
                        <h3 className="font-heading text-base font-bold sm:text-lg">
                            {isDragActive ? 'Drop file here' : instructionText}
                        </h3>
                        <p className="text-sm text-on-chassis-muted">
                            or <span className="font-semibold text-on-chassis underline underline-offset-2">click to browse</span>
                        </p>
                    </div>

                    <p id={`${inputId}-instructions`} className="font-mono text-xs text-on-chassis-muted">
                        {descriptionText}
                    </p>
                </div>
            </div>
        </div>
    );
}
