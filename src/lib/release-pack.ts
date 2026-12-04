import { decodeImage, zipFiles } from './image-engine';
import { checkInputSize } from './image-composition';
import { DEFAULT_STYLE, exportKit, outputName, slotName, TARGET_PRESETS, type Target } from './screenshot-kit';
import { CLIP_LIMITS, PACK_LABELS } from './clip-types';

const TARGET_FOLDERS = {
    'phone-listing': 'app-listing',
    'site-hero': 'website',
    'social-square': 'social',
};

export const RELEASE_TARGETS: readonly Target[] = TARGET_PRESETS.filter(target => Object.hasOwn(TARGET_FOLDERS, target.id));
export const MAX_RELEASE_SCREENSHOTS = 6;
export const RELEASE_PACK_STORAGE_KEY = 'nice-tools.release-pack.v1';

export type ReleasePackSettings = { name: string; background: string; targets: string[] };
export const DEFAULT_RELEASE_PACK: ReleasePackSettings = {
    name: 'App release',
    background: DEFAULT_STYLE.background,
    targets: RELEASE_TARGETS.map(target => target.id),
};

const isColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

export function parseReleasePackSettings(raw: string | null): ReleasePackSettings {
    try {
        const data: unknown = raw && JSON.parse(raw);
        if (!data || typeof data !== 'object') return DEFAULT_RELEASE_PACK;
        const name = 'name' in data && typeof data.name === 'string' ? data.name.trim().slice(0, 80) : '';
        const background = 'background' in data && typeof data.background === 'string' && isColor(data.background)
            ? data.background : DEFAULT_RELEASE_PACK.background;
        const selected: unknown = 'targets' in data ? data.targets : null;
        const targets = Array.isArray(selected) ? RELEASE_TARGETS.filter(target => selected.includes(target.id)).map(target => target.id) : [];
        return { name: name || DEFAULT_RELEASE_PACK.name, background, targets: targets.length ? targets : DEFAULT_RELEASE_PACK.targets };
    } catch {
        return DEFAULT_RELEASE_PACK;
    }
}

type ArchiveAsset = { path: string; data: Blob; detail: string };
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export async function buildReleasePack({
    settings, screenshots, clip, signal, onProgress,
}: {
    settings: ReleasePackSettings;
    screenshots: { file: File; caption: string }[];
    clip?: { file: File; seconds: number };
    signal?: AbortSignal;
    onProgress?: (message: string) => void;
}): Promise<{ blob: Blob; name: string; files: string[]; warnings: string[] }> {
    if (screenshots.length < 1 || screenshots.length > MAX_RELEASE_SCREENSHOTS) {
        throw new Error(`Add 1 to ${MAX_RELEASE_SCREENSHOTS} screenshots.`);
    }
    const targets = RELEASE_TARGETS.filter(target => settings.targets.includes(target.id));
    if (!targets.length) throw new Error('Choose at least one release target.');
    if (!isColor(settings.background)) throw new Error('Enter a valid background color.');
    const { name, background } = settings;
    const color = Number.parseInt(background.slice(1), 16);
    const luma = (color >> 16) * 0.299 + ((color >> 8) & 255) * 0.587 + (color & 255) * 0.114;
    const style = { ...DEFAULT_STYLE, frame: 'none' as const, background, backgroundEnd: background, captionColor: luma > 140 ? '#111827' : '#ffffff' };

    const assets: ArchiveAsset[] = [];
    const warnings: string[] = [];
    for (const [index, screenshot] of screenshots.entries()) {
        signal?.throwIfAborted();
        onProgress?.(`Rendering screenshot ${index + 1} of ${screenshots.length}…`);
        try {
            if (screenshot.file.size > 50 * 1024 * 1024) throw new Error('Choose an image of 50 MB or less.');
            const decoded = await decodeImage(screenshot.file);
            try {
                checkInputSize(decoded.width, decoded.height);
                const shotName = slotName(screenshot.file.name);
                const results = await exportKit(
                    [{ image: decoded.source, name: shotName, caption: screenshot.caption, width: decoded.width, height: decoded.height }],
                    { style, targets, format: 'png', quality: 100 }, undefined, signal,
                );
                for (const result of results) {
                    const target = result.target;
                    if (!target) continue;
                    const folder = Object.entries(TARGET_FOLDERS).find(([id]) => id === target.id)?.[1];
                    if (!folder) continue;
                    const path = `${folder}/${outputName(index, screenshots.length, shotName, result, 'png')}`;
                    assets.push({ path, data: result.blob, detail: `${result.width}×${result.height} PNG` });
                }
            } finally {
                decoded.close();
            }
        } catch (cause) {
            signal?.throwIfAborted();
            warnings.push(`Screenshot ${index + 1}: ${message(cause)}`);
        }
    }
    if (!assets.length) throw new Error(warnings[0] || 'No screenshots could be exported.');

    if (clip) {
        signal?.throwIfAborted();
        onProgress?.('Preparing the demo clip…');
        try {
            const [{ inspectMedia }, { exportDemoClipPack }] = await Promise.all([
                import('./media-inspection'), import('./clip-pack'),
            ]);
            const info = await inspectMedia(clip.file, 'video');
            const end = Math.min(clip.seconds, info.duration, CLIP_LIMITS.animatedSeconds);
            signal?.throwIfAborted();
            const outcomes = await exportDemoClipPack({
                file: clip.file, signal,
                settings: {
                    range: { start: 0, end }, posterTime: 0, maxWidth: 960, fps: 12,
                    webpQuality: 75, keepAudio: false, posterFormat: 'jpeg',
                },
                onOutcome: outcome => onProgress?.(`Finished checking ${PACK_LABELS[outcome.variant]}…`),
            });
            for (const outcome of outcomes) {
                if (outcome.status === 'done') {
                    const fileName = outcome.variant === 'poster' ? 'demo-poster.jpg' : `demo.${outcome.variant}`;
                    assets.push({ path: `website/demo/${fileName}`, data: outcome.blob, detail: outcome.verified });
                } else {
                    warnings.push(`${PACK_LABELS[outcome.variant]}: ${outcome.error}`);
                }
            }
        } catch (cause) {
            signal?.throwIfAborted();
            warnings.push(`Demo clip: ${message(cause)}`);
        }
    }

    signal?.throwIfAborted();
    onProgress?.('Packing the ZIP…');
    const manifest = {
        release: name.trim().slice(0, 80) || DEFAULT_RELEASE_PACK.name,
        background,
        files: assets.map(({ path, data, detail }) => ({ path, bytes: data.size, detail })),
        warnings,
    };
    const zipName = manifest.release.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app-release';
    const entries = [...assets, { path: 'manifest.json', data: JSON.stringify(manifest, null, 2) }];
    const blob = await zipFiles(entries);
    signal?.throwIfAborted();
    return { blob, name: `${zipName}-pack.zip`, files: entries.map(entry => entry.path), warnings };
}
