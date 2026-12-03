// Main-thread client for clip edits in the bundled FFmpeg worker.
// Keeps its own worker so a clip page never shares a running job with another media page.
import { planClipJob } from './clip-ffmpeg'
import type { ClipEdit, ClipFile } from './clip-types'
import { MAX_FILE_SIZE_BYTES, MAX_FILE_SIZE_MB, type VideoConversionProgress, type VideoWorkerMessage, type VideoWorkerResponse } from '@/types/video-conversion'
import type { MediaEncoderSupport } from './media-formats'

type Job = {
  id: string
  onProgress?: (progress: VideoConversionProgress) => void
  resolve: (files: ClipFile[]) => void
  reject: (error: Error) => void
}

type Session = {
  worker: Worker
  ready: Promise<MediaEncoderSupport>
  active?: Job
  close: (error?: Error) => void
}

let session: Session | undefined
let jobCount = 0

const abortError = () => new DOMException('The export was cancelled.', 'AbortError')

function getSession(): Session {
  if (session) return session
  const worker = new Worker('/workers/video-converter.worker.js', { type: 'module' })
  let resolveReady: (support: MediaEncoderSupport) => void = () => {}
  let rejectReady: (error: Error) => void = () => {}
  const ready = new Promise<MediaEncoderSupport>((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })
  // Callers that only check capabilities may never await a failure.
  ready.catch(() => {})
  const timeout = setTimeout(() => next.close(new Error('The bundled media encoder did not respond.')), 60_000)
  const next: Session = {
    worker,
    ready,
    close(error = abortError()) {
      clearTimeout(timeout)
      worker.terminate()
      rejectReady(error)
      next.active?.reject(error)
      next.active = undefined
      if (session === next) session = undefined
    },
  }
  worker.onmessage = ({ data }: MessageEvent<VideoWorkerResponse>) => {
    if (data.type === 'ready') {
      clearTimeout(timeout)
      resolveReady(data.payload)
    } else if (data.type === 'init-error') {
      next.close(new Error(data.payload.message))
    } else if (data.type === 'progress' && next.active?.id === data.payload.id) {
      next.active.onProgress?.(data.payload)
    } else if (data.type === 'clip-result' && next.active?.id === data.payload.id) {
      const job = next.active
      next.active = undefined
      if (data.payload.status === 'success') {
        job.resolve(data.payload.files)
      } else {
        // FFmpeg may be left in a bad state after a failed run; start fresh next time.
        next.close(new Error(data.payload.error))
        job.reject(new Error(data.payload.error))
      }
    }
  }
  worker.onerror = () => next.close(new Error('The bundled media encoder could not start or stopped unexpectedly.'))
  worker.postMessage({ type: 'init', payload: { multiThreaded: false } } satisfies VideoWorkerMessage)
  session = next
  return next
}

/** Loads the bundled FFmpeg once and reports which outputs it can encode. */
export function getClipEncoderSupport(): Promise<MediaEncoderSupport> {
  return getSession().ready
}

/** Stops any running edit and frees the worker. */
export function closeClipWorker() {
  session?.close()
}

/**
 * Runs one edit. `sources` are given in the order the edit reads them
 * (one source, or one PNG per frame for the GIF maker).
 */
export async function runClipEdit({
  edit,
  sources,
  signal,
  onProgress,
}: {
  edit: ClipEdit
  sources: Blob[]
  signal?: AbortSignal
  onProgress?: (progress: VideoConversionProgress) => void
}): Promise<ClipFile[]> {
  const plan = planClipJob(edit)
  if (sources.length !== plan.inputs.length) throw new Error('The edit needs a different number of inputs.')
  const total = sources.reduce((sum, source) => sum + source.size, 0)
  if (sources.some(source => !source.size)) throw new Error('The selected file is empty.')
  if (total > MAX_FILE_SIZE_BYTES) {
    throw new Error(sources.length === 1
      ? `Choose a file up to ${MAX_FILE_SIZE_MB} MB.`
      : `The frames add up to more than ${MAX_FILE_SIZE_MB} MB. Use fewer images or a smaller size.`)
  }
  if (signal?.aborted) throw abortError()

  const current = getSession()
  if (current.active) throw new Error('Another media export is already running.')
  const id = `clip-${++jobCount}`
  const abort = () => current.close()
  signal?.addEventListener('abort', abort, { once: true })
  try {
    return await new Promise<ClipFile[]>((resolve, reject) => {
      current.active = { id, onProgress, resolve, reject }
      void (async () => {
        const support = await current.ready
        if (plan.requires && !support[plan.requires]) throw new Error('This export is unavailable in the bundled encoder.')
        const inputs = await Promise.all(sources.map(async (source, index) => ({
          name: plan.inputs[index],
          data: await source.arrayBuffer(),
        })))
        if (current.active?.id !== id) return
        current.worker.postMessage(
          { type: 'clip', payload: { id, inputs, edit } } satisfies VideoWorkerMessage,
          inputs.map(input => input.data),
        )
      })().catch((error: unknown) => {
        if (current.active?.id !== id) return
        current.active = undefined
        reject(error instanceof Error ? error : new Error(String(error)))
      })
    })
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}
