import type { ImageFile, MetadataSummary } from '@/types/exif-stripper';
import { verifyShareImage } from './image-sharing';

async function summarizeExif(file: File): Promise<MetadataSummary> {
    const { load } = await import('exifreader');
    const { exif, gps } = await load(await file.arrayBuffer(), { expanded: true, async: true });
    const location = gps?.Latitude !== undefined && gps.Longitude !== undefined
        ? { latitude: gps.Latitude, longitude: gps.Longitude, altitude: gps.Altitude }
        : undefined;
    const dateTaken = exif?.DateTimeOriginal?.description ?? exif?.DateTime?.description;
    const number = (value: unknown) => {
        const parsed = typeof value === 'string' ? Number.parseFloat(value) : value;
        return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined;
    };
    const privacyScore = (location ? 50 : 0) + (exif?.Model ? 10 : 0) +
        (exif?.DateTimeOriginal ? 10 : dateTaken ? 5 : 0) +
        (exif?.Software ? 5 : 0) + (exif?.UserComment || exif?.ImageDescription ? 10 : 0);

    return {
        privacyScore,
        gps: location,
        cameraModel: exif?.Model?.description,
        cameraMake: exif?.Make?.description,
        dateTaken,
        software: exif?.Software?.description,
        exposureTime: exif?.ExposureTime?.description,
        iso: number(exif?.ISOSpeedRatings?.description),
        fNumber: number(exif?.FNumber?.description),
        focalLength: exif?.FocalLength?.description,
    };
}

export async function stripMultipleFiles(files: ImageFile[], onProgress: (file: ImageFile) => void): Promise<ImageFile[]> {
    const results: ImageFile[] = [];
    for (const file of files) {
        if (file.status === 'done') {
            results.push(file);
            continue;
        }
        onProgress({ ...file, status: 'processing', error: undefined });
        let result: ImageFile;
        try {
            const { blob } = await verifyShareImage(file.file);
            const metadata = await summarizeExif(file.file).catch(() => ({ privacyScore: 0 }));
            result = { ...file, status: 'done', strippedBlob: blob, strippedSize: blob.size, metadata, error: undefined };
        } catch (cause) {
            result = {
                ...file,
                status: 'error',
                strippedBlob: undefined,
                strippedSize: undefined,
                error: cause instanceof Error ? cause.message : 'The file could not be cleaned and verified.',
            };
        }
        results.push(result);
        onProgress(result);
    }
    return results;
}
