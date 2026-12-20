'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Download, FilePlus, Play, Plus, Trash2, X } from 'lucide-react';
import { DropZone } from '@/components/drop-zone';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { downloadBlob } from '@/lib/download';
import {
  SUBTITLE_MAX_BYTES,
  formatSubtitleTime,
  parseSubtitleTime,
  parseSubtitles,
  plainCueText,
  serializeSubtitles,
  shiftSubtitles,
  subtitleOverlaps,
  validateSubtitleCue,
  type SubtitleCue,
  type SubtitleDocument,
  type SubtitleFormat,
} from '@/lib/subtitles';
import { panel, stage } from '@/components/workbench';

const PAGE_SIZE = 100;
const NEW_CUE_MS = 2000;
const FORMAT_LABELS: Record<SubtitleFormat, string> = { srt: 'SubRip (.srt)', vtt: 'WebVTT (.vtt)' };

/** A cue plus a stable key so list rows and the editor survive sorting and deletes. */
type Row = SubtitleCue & { key: number };
type Draft = { start: string; end: string; text: string };

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message) || fallback;
const isSubtitleFile = (file: File) => /\.(srt|vtt)$/i.test(file.name);
const toCue = ({ startMs, endMs, text, identifier, settings }: Row): SubtitleCue => ({
  startMs, endMs, text,
  ...(identifier !== undefined && { identifier }),
  ...(settings !== undefined && { settings }),
});
const draftOf = (cue: SubtitleCue, format: SubtitleFormat): Draft => ({
  start: formatSubtitleTime(cue.startMs, format),
  end: formatSubtitleTime(cue.endMs, format),
  text: cue.text,
});

/** Read a subtitle file as strict UTF-8; a leading BOM is dropped by the decoder. */
async function readSubtitleFile(file: File) {
  if (file.size > SUBTITLE_MAX_BYTES) {
    throw new Error(`${file.name} is larger than ${Math.round(SUBTITLE_MAX_BYTES / 1_000_000)} MB. Split it or trim it before importing.`);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error(`${file.name} is not valid UTF-8. Open it in a text or subtitle editor, save it with UTF-8 encoding, then import it again.`);
  }
}

/** Local SRT and WebVTT editor: import or paste, retime, edit, preview over a video and export. */
export function SubtitleWorkspace({ slug }: { slug: string }) {
  return <Workspace key={slug} />;
}

function Workspace() {
  const id = useId();
  const nextKey = useRef(0);
  const importRequest = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [doc, setDoc] = useState<SubtitleDocument | null>(null);
  const [name, setName] = useState('subtitles');
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>({ start: '', end: '', text: '' });
  const [draftError, setDraftError] = useState('');
  const [page, setPage] = useState(0);
  const [paste, setPaste] = useState('');
  const [shift, setShift] = useState('');
  const [exportFormat, setExportFormat] = useState<SubtitleFormat>('srt');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoName, setVideoName] = useState('');
  const [videoError, setVideoError] = useState(false);
  const [timeMs, setTimeMs] = useState(0);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  const format = doc?.format ?? 'srt';
  const overlaps = useMemo(() => new Set(subtitleOverlaps(rows)), [rows]);
  const selectedIndex = rows.findIndex(row => row.key === selected);
  const selectedRow = selectedIndex >= 0 ? rows[selectedIndex] : null;
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const visible = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const sorted = rows.every((row, index) => index === 0 || rows[index - 1].startMs <= row.startMs);
  const focusKey = visible.some(row => row.key === selected) ? selected : visible[0]?.key;
  const captions = videoUrl
    ? rows.filter(row => row.startMs <= timeMs && timeMs < row.endMs).map(row => plainCueText(row.text)).filter(Boolean)
    : [];

  function withKeys(cues: SubtitleCue[]): Row[] {
    return cues.map(cue => ({ ...cue, key: nextKey.current++ }));
  }

  function select(row: Row | null, index = row ? rows.indexOf(row) : -1, docFormat = format) {
    setSelected(row?.key ?? null);
    setDraftError('');
    if (row) {
      setDraft(draftOf(row, docFormat));
      if (index >= 0) setPage(Math.floor(index / PAGE_SIZE));
    }
  }

  function load(next: SubtitleDocument, fileName: string, status: string) {
    const nextRows = withKeys(next.cues);
    setDoc(next);
    setRows(nextRows);
    setName(fileName.replace(/\.(srt|vtt|txt)$/i, '') || 'subtitles');
    setExportFormat(next.format);
    setPage(0);
    setError('');
    setNotice(status);
    setSelected(nextRows[0]?.key ?? null);
    setDraftError('');
    if (nextRows[0]) setDraft(draftOf(nextRows[0], next.format));
  }

  function loadSource(source: string, fileName: string) {
    const parsed = parseSubtitles(source);
    load(parsed, fileName, `Loaded ${parsed.cues.length} ${parsed.cues.length === 1 ? 'cue' : 'cues'} from ${fileName}.`);
  }

  async function importFile(files: File[]) {
    const file = files[0];
    if (!file) return;
    const request = ++importRequest.current;
    try {
      const source = await readSubtitleFile(file);
      if (request === importRequest.current) loadSource(source, file.name);
    } catch (cause) {
      if (request !== importRequest.current) return;
      setNotice('');
      setError(message(cause, `Could not read ${file.name}.`));
    }
  }

  function importPaste() {
    importRequest.current++;
    try {
      if (!paste.trim()) throw new Error('Paste SRT or WebVTT text first.');
      if (new TextEncoder().encode(paste).length > SUBTITLE_MAX_BYTES) {
        throw new Error(`Pasted text is larger than ${Math.round(SUBTITLE_MAX_BYTES / 1_000_000)} MB. Split it before importing.`);
      }
      loadSource(paste, 'pasted subtitles');
      setPaste('');
    } catch (cause) {
      setNotice('');
      setError(message(cause, 'Could not read the pasted subtitles.'));
    }
  }

  function startBlank() {
    importRequest.current++;
    load({ format: 'srt', cues: [] }, 'subtitles', 'Started a blank subtitle file. Add a cue to begin.');
  }

  function changeDraft(next: Draft) {
    setDraft(next);
    if (!selectedRow) return;
    try {
      const cue = { ...toCue(selectedRow), startMs: parseSubtitleTime(next.start), endMs: parseSubtitleTime(next.end), text: next.text };
      validateSubtitleCue(cue);
      setRows(current => current.map(row => (row.key === selectedRow.key ? { ...cue, key: row.key } : row)));
      setDraftError('');
    } catch (cause) {
      setDraftError(message(cause, 'Check the start, end and text of this cue.'));
    }
  }

  function addCue() {
    const anchor = selectedRow ?? rows.at(-1);
    const startMs = videoUrl && videoRef.current ? Math.round(videoRef.current.currentTime * 1000) : anchor?.endMs ?? 0;
    const row: Row = { startMs, endMs: startMs + NEW_CUE_MS, text: 'New subtitle', key: nextKey.current++ };
    const index = selectedRow ? selectedIndex + 1 : rows.length;
    setRows(current => [...current.slice(0, index), row, ...current.slice(index)]);
    setSelected(row.key);
    setDraft(draftOf(row, format));
    setDraftError('');
    setPage(Math.floor(index / PAGE_SIZE));
  }

  function deleteCue() {
    if (!selectedRow) return;
    const remaining = rows.filter(row => row.key !== selectedRow.key);
    setRows(remaining);
    const next = remaining[Math.min(selectedIndex, remaining.length - 1)] ?? null;
    select(next, next ? Math.min(selectedIndex, remaining.length - 1) : -1);
  }

  function sortByTime() {
    const next = [...rows].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    setRows(next);
    if (selectedRow) setPage(Math.floor(next.indexOf(selectedRow) / PAGE_SIZE));
  }

  function applyShift() {
    if (!doc) return;
    try {
      if (!/^[+-]?\d+$/.test(shift.trim())) throw new Error('Enter a whole number of milliseconds, like 1500 or -250.');
      const offset = Number(shift.trim());
      const shifted = shiftSubtitles({ ...doc, cues: rows.map(toCue) }, offset);
      const nextRows = shifted.cues.map((cue, index) => ({ ...cue, key: rows[index].key }));
      setDoc(shifted);
      setRows(nextRows);
      const current = nextRows.find(row => row.key === selected);
      if (current) setDraft(draftOf(current, shifted.format));
      setDraftError('');
      setError('');
      setNotice(`Shifted ${nextRows.length} ${nextRows.length === 1 ? 'cue' : 'cues'} by ${offset > 0 ? '+' : ''}${offset} ms.`);
    } catch (cause) {
      setNotice('');
      setError(message(cause, 'Could not shift these subtitles.'));
    }
  }

  function exportFile() {
    if (!doc) return;
    try {
      const text = serializeSubtitles({ ...doc, cues: rows.map(toCue) }, exportFormat);
      const type = exportFormat === 'vtt' ? 'text/vtt' : 'application/x-subrip';
      downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), `${name}.${exportFormat}`);
      setError('');
    } catch (cause) {
      setError(message(cause, 'Could not export these subtitles.'));
    }
  }

  function chooseVideo(file: File | undefined) {
    if (!file) return;
    setVideoUrl(URL.createObjectURL(file));
    setVideoName(file.name);
    setVideoError(false);
    setTimeMs(0);
  }

  function clearVideo() {
    setVideoUrl('');
    setVideoName('');
    setVideoError(false);
    setTimeMs(0);
  }

  function seek(ms: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = ms / 1000;
    setTimeMs(ms);
    void video.play().catch(() => {});
  }

  function setDraftTime(field: 'start' | 'end') {
    const video = videoRef.current;
    if (!video) return;
    changeDraft({ ...draft, [field]: formatSubtitleTime(Math.round(video.currentTime * 1000), format) });
  }

  function listKeys(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    if (!rows.length) return;
    const from = selectedIndex < 0 ? 0 : selectedIndex;
    const index = event.key === 'Home' ? 0
      : event.key === 'End' ? rows.length - 1
        : Math.max(0, Math.min(rows.length - 1, from + (event.key === 'ArrowDown' ? 1 : -1)));
    select(rows[index], index);
    requestAnimationFrame(() => document.getElementById(`${id}-cue-${rows[index].key}`)?.focus());
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2" data-testid="subtitle-workspace">
      <div className="flex min-w-0 flex-col gap-4">
        <section aria-label="Subtitle source" className={`grid gap-3 ${panel}`}>
          <DropZone
            inputId={`${id}-file`}
            accept=".srt,.vtt,text/vtt,application/x-subrip"
            validator={isSubtitleFile}
            multiple={false}
            instructionText="Choose an .srt or .vtt file"
            descriptionText={`UTF-8 text up to ${Math.round(SUBTITLE_MAX_BYTES / 1_000_000)} MB · Stays on this device`}
            className="min-h-28"
            onFilesAdded={files => void importFile(files)}
          />
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-paste`}>Or paste subtitles</Label>
            <Textarea
              id={`${id}-paste`}
              data-testid="subtitle-paste"
              value={paste}
              onChange={event => setPaste(event.target.value)}
              placeholder={'1\n00:00:01,000 --> 00:00:03,000\nHello'}
              className="max-h-48 min-h-24 font-mono"
              spellCheck={false}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={importPaste} disabled={!paste.trim()}>
              <FilePlus />Load pasted text
            </Button>
            <Button type="button" variant="outline" onClick={startBlank}><Plus />Start blank</Button>
          </div>
          <div aria-live="polite" className="grid gap-2">
            {error && <Alert role="alert" variant="destructive" data-testid="subtitle-error"><AlertDescription>{error}</AlertDescription></Alert>}
            {notice && <p className="text-sm text-muted-foreground" data-testid="subtitle-status">{notice}</p>}
          </div>
        </section>

        <section aria-label="Video preview" className={`p-3 sm:p-4 ${stage}`}>
          <div className="dark grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-video`}>Preview video (optional)</Label>
            <div className="flex min-w-0 items-center gap-2">
              <Input
                id={`${id}-video`}
                type="file"
                accept="video/*,.mkv,.mov,.m4v"
                className="min-w-0"
                onChange={event => { chooseVideo(event.target.files?.[0]); event.target.value = ''; }}
              />
              {videoUrl && (
                <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove preview video" onClick={clearVideo}><X /></Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{videoName ? `${videoName} · plays locally` : 'Plays locally; captions show as plain text.'}</p>
          </div>
          {videoUrl && (
            <div className="relative overflow-hidden rounded-sm bg-black" data-testid="subtitle-video-preview">
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                playsInline
                className="max-h-80 w-full"
                onTimeUpdate={event => setTimeMs(Math.round(event.currentTarget.currentTime * 1000))}
                onSeeked={event => setTimeMs(Math.round(event.currentTarget.currentTime * 1000))}
                onError={() => setVideoError(true)}
              />
              {captions.length > 0 && (
                <div className="pointer-events-none absolute inset-x-2 bottom-12 flex flex-col items-center gap-1" aria-live="off" data-testid="subtitle-caption">
                  {captions.map((caption, index) => (
                    <p key={index} className="max-w-full wrap-anywhere bg-black/75 px-2 py-0.5 text-center text-sm whitespace-pre-line text-white sm:text-base">{caption}</p>
                  ))}
                </div>
              )}
            </div>
          )}
          {videoError && <p role="status" className="text-xs text-muted-foreground">This video could not play in your browser. You can still edit and download the subtitles.</p>}
          </div>
        </section>
      </div>

      <div className={`flex min-w-0 flex-col gap-4 self-start ${panel}`}>
        {!doc ? (
          <p className="text-sm text-muted-foreground">Import a file, paste subtitles or start blank to edit cues here.</p>
        ) : (
          <>
            <section aria-label="Cues" className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-medium" data-testid="subtitle-count">
                  {rows.length} {rows.length === 1 ? 'cue' : 'cues'}
                  {overlaps.size > 0 && <span className="text-muted-foreground"> · {overlaps.size} overlapping</span>}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={sortByTime} disabled={sorted}><ArrowDownUp />Sort by time</Button>
                  <Button type="button" size="sm" variant="outline" onClick={addCue}><Plus />Add cue</Button>
                </div>
              </div>
              {overlaps.size > 0 && (
                <p className="text-xs text-muted-foreground">Overlapping cues are allowed. Players show them at the same time.</p>
              )}
              {rows.length > 0 && (
                <ul
                  aria-label="Subtitle cues"
                  className="max-h-96 divide-y overflow-y-auto rounded-md border"
                  onKeyDown={listKeys}
                  data-testid="subtitle-cue-list"
                >
                  {visible.map((row, offset) => {
                    const index = currentPage * PAGE_SIZE + offset;
                    const active = row.key === selected;
                    return (
                      <li key={row.key}>
                        <button
                          type="button"
                          id={`${id}-cue-${row.key}`}
                          aria-current={active ? 'true' : undefined}
                          tabIndex={row.key === focusKey ? 0 : -1}
                          onClick={() => select(row, index)}
                          className={`grid w-full gap-0.5 px-3 py-2 text-left text-xs outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring ${active ? 'bg-muted' : ''}`}
                          data-testid="subtitle-cue"
                        >
                          <span className="flex flex-wrap items-center gap-2 font-mono text-muted-foreground">
                            <span>#{index + 1}</span>
                            <span>{formatSubtitleTime(row.startMs, format)} → {formatSubtitleTime(row.endMs, format)}</span>
                            {overlaps.has(index) && <Badge variant="outline">Overlap</Badge>}
                          </span>
                          <span className="line-clamp-2 break-words whitespace-pre-line">{plainCueText(row.text) || ' '}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {pages > 1 && (
                <nav aria-label="Cue pages" className="flex items-center justify-between gap-2 text-xs">
                  <Button type="button" size="sm" variant="ghost" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
                    <ChevronLeft />Previous
                  </Button>
                  <span>Page {currentPage + 1} of {pages}</span>
                  <Button type="button" size="sm" variant="ghost" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>
                    Next<ChevronRight />
                  </Button>
                </nav>
              )}
            </section>

            {selectedRow && (
              <form aria-label="Edit cue" className="grid gap-3 rounded-md border bg-surface-alt p-3" onSubmit={event => event.preventDefault()} data-testid="subtitle-editor">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-medium">Cue #{selectedIndex + 1}</h2>
                  <div className="flex gap-1">
                    {videoUrl && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => seek(selectedRow.startMs)}><Play />Play cue</Button>
                    )}
                    <Button type="button" size="sm" variant="ghost" onClick={deleteCue}><Trash2 />Delete</Button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(['start', 'end'] as const).map(field => (
                    <div key={field} className="grid min-w-0 gap-1.5">
                      <Label htmlFor={`${id}-${field}`}>{field === 'start' ? 'Start' : 'End'}</Label>
                      <Input
                        id={`${id}-${field}`}
                        value={draft[field]}
                        onChange={event => changeDraft({ ...draft, [field]: event.target.value })}
                        className="font-mono"
                        inputMode="decimal"
                        spellCheck={false}
                        aria-invalid={!!draftError || undefined}
                        aria-describedby={`${id}-cue-help`}
                      />
                      {videoUrl && (
                        <Button type="button" size="sm" variant="outline" onClick={() => setDraftTime(field)}>Use video time</Button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-text`}>Text</Label>
                  <Textarea
                    id={`${id}-text`}
                    value={draft.text}
                    onChange={event => changeDraft({ ...draft, text: event.target.value })}
                    className="min-h-20"
                    aria-invalid={!!draftError || undefined}
                    aria-describedby={`${id}-cue-help`}
                  />
                </div>
                <p id={`${id}-cue-help`} className={`text-xs ${draftError ? 'text-destructive' : 'text-muted-foreground'}`} data-testid="subtitle-cue-error">
                  {draftError || 'Times like 00:01.250 or 00:00:01,250. Changes apply as you type.'}
                </p>
              </form>
            )}

            <section aria-label="Shift all cues" className="grid gap-1.5">
              <Label htmlFor={`${id}-shift`}>Shift all cues (ms)</Label>
              <form className="flex gap-2" onSubmit={event => { event.preventDefault(); applyShift(); }}>
                <Input
                  id={`${id}-shift`}
                  value={shift}
                  onChange={event => setShift(event.target.value)}
                  inputMode="numeric"
                  placeholder="-250 or 1500"
                  className="min-w-0 font-mono"
                />
                <Button type="submit" variant="outline" disabled={!shift.trim() || rows.length === 0}>Shift</Button>
              </form>
              <p className="text-xs text-muted-foreground">Negative values move cues earlier. No cue can start before 0.</p>
            </section>

            <section aria-label="Export" className="grid gap-1.5">
              <Label htmlFor={`${id}-format`}>Export format</Label>
              <div className="flex flex-wrap gap-2">
                <Select value={exportFormat} onValueChange={value => setExportFormat(value as SubtitleFormat)}>
                  <SelectTrigger id={`${id}-format`} className="min-w-40 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(FORMAT_LABELS) as SubtitleFormat[]).map(option => (
                      <SelectItem key={option} value={option}>{FORMAT_LABELS[option]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="button" onClick={exportFile} disabled={rows.length === 0 || !!draftError}>
                  <Download />Download {exportFormat.toUpperCase()}
                </Button>
              </div>
              {draftError && <p className="text-xs text-muted-foreground">Fix the selected cue before exporting.</p>}
              {exportFormat !== format && <p className="text-xs text-muted-foreground">Conversion keeps the text and timing and removes format-specific styling and placement.</p>}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
