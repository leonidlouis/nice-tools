import { Badge } from '@/components/ui/badge';
import { formatBytes } from '@/lib/video-conversion';
import type { MediaInspection, MediaTrack } from '@/lib/media-inspection';

export function formatClock(seconds: number) {
  const total = Math.max(0, seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total < 60 ? total.toFixed(2).padStart(5, '0') : String(Math.floor(total % 60)).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b py-1.5 last:border-b-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-mono break-all">{value}</dd>
    </div>
  );
}

function trackRows(track: MediaTrack): [string, string][] {
  const codec = track.codecParameter ? `${track.codec} (${track.codecParameter})` : track.codec;
  if (track.kind === 'video') {
    return [
      ['Codec', codec],
      ['Dimensions', `${track.width} × ${track.height} px`],
      ['Frame rate', track.frameRate ? `${track.frameRate.toFixed(2)} fps` : 'Unknown'],
      ...(track.rotation ? [['Rotation', `${track.rotation}°`] as [string, string]] : []),
    ];
  }
  return [
    ['Codec', codec],
    ['Sample rate', `${track.sampleRate.toLocaleString()} Hz`],
    ['Channels', track.channels === 1 ? 'Mono' : track.channels === 2 ? 'Stereo' : String(track.channels)],
  ];
}

/** Container summary and one block per audio or video track. */
export function MediaDetails({ inspection }: { inspection: MediaInspection }) {
  return (
    <div className="grid gap-4 text-sm">
      <dl>
        <Row label="Container" value={`${inspection.container} (${inspection.mimeType})`} />
        <Row label="Duration" value={formatClock(inspection.duration)} />
        <Row label="File size" value={formatBytes(inspection.size)} />
        {inspection.duration > 0 && (
          <Row label="Average bitrate" value={`${Math.round((inspection.size * 8) / inspection.duration / 1000).toLocaleString()} kbps`} />
        )}
      </dl>
      {inspection.tracks.map(track => (
        <section key={track.id} aria-label={`Track ${track.id}`} className="grid gap-1">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold capitalize">{track.kind} track {track.id}</h3>
            <Badge variant={track.browserDecodable ? 'secondary' : 'outline'}>
              {track.browserDecodable ? 'Browser can decode' : 'No browser decoder'}
            </Badge>
          </div>
          <dl>{trackRows(track).map(([label, value]) => <Row key={label} label={label} value={value} />)}</dl>
        </section>
      ))}
    </div>
  );
}
