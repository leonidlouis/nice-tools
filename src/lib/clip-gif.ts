// GIF structure reading and frame preparation for the GIF tools.
import { CLIP_LIMITS } from './clip-types'
import { canvasToBlob, createCanvas, throwIfAborted } from './clip-frames'

export type GifInfo = {
  width: number
  height: number
  frames: number
  /** Stored delay per frame in milliseconds. Browsers show 0 and 10 ms delays at about 100 ms. */
  delaysMs: number[]
  /** Extra plays after the first from the NETSCAPE block: 0 repeats forever, null plays once. */
  loopCount: number | null
}

/** Reads a GIF's screen size, frame count, delays and loop count without decoding pixels. */
export function readGifInfo(bytes: Uint8Array): GifInfo {
  const ascii = String.fromCharCode(...bytes.subarray(0, 6))
  if (ascii !== 'GIF87a' && ascii !== 'GIF89a') throw new Error('This file is not a GIF.')
  const u16 = (at: number) => {
    if (at + 1 >= bytes.length) throw new Error('The GIF ends unexpectedly.')
    return bytes[at] | (bytes[at + 1] << 8)
  }
  const width = u16(6)
  const height = u16(8)
  let offset = 13
  if (bytes[10] & 0x80) offset += 3 * 2 ** ((bytes[10] & 7) + 1)

  const delaysMs: number[] = []
  let loopCount: number | null = null
  let pendingDelay = 0
  const skipSubBlocks = () => {
    while (offset < bytes.length && bytes[offset] !== 0) offset += bytes[offset] + 1
    offset += 1
  }

  while (offset < bytes.length) {
    const block = bytes[offset]
    if (block === 0x3b) break
    if (block === 0x21) {
      const label = bytes[offset + 1]
      offset += 2
      if (label === 0xf9 && bytes[offset] === 4) {
        pendingDelay = u16(offset + 2) * 10
      } else if (label === 0xff && bytes[offset] === 11 &&
          String.fromCharCode(...bytes.subarray(offset + 1, offset + 12)) === 'NETSCAPE2.0' &&
          bytes[offset + 12] === 3 && bytes[offset + 13] === 1) {
        loopCount = u16(offset + 14)
      }
      skipSubBlocks()
    } else if (block === 0x2c) {
      const packed = bytes[offset + 9]
      offset += 10
      if (packed & 0x80) offset += 3 * 2 ** ((packed & 7) + 1)
      offset += 1 // LZW minimum code size
      skipSubBlocks()
      delaysMs.push(pendingDelay)
      pendingDelay = 0
    } else {
      throw new Error('The GIF has an unknown block and may be damaged.')
    }
  }
  if (!delaysMs.length) throw new Error('The GIF has no frames.')
  if (offset > bytes.length) throw new Error('The GIF ends unexpectedly.')
  return { width, height, frames: delaysMs.length, delaysMs, loopCount }
}

/** Rejects GIFs whose disassembly would exceed the frame or memory bounds. */
export function checkGifBounds(info: GifInfo) {
  if (!info.width || !info.height || info.width > CLIP_LIMITS.maxDimension || info.height > CLIP_LIMITS.maxDimension) {
    throw new Error(`Choose a GIF up to ${CLIP_LIMITS.maxDimension} pixels wide and tall.`)
  }
  if (info.frames > CLIP_LIMITS.maxGifFrames) throw new Error(`Choose a GIF with up to ${CLIP_LIMITS.maxGifFrames} frames.`)
  if (info.frames * info.width * info.height > CLIP_LIMITS.maxGifPixels) {
    throw new Error('This GIF has too many large frames to unpack in the browser.')
  }
}

export type FrameLayout = {
  width: number
  height: number
  fit: 'contain' | 'cover'
  /** CSS color, or null to keep transparency. */
  background: string | null
}

/** Draws each image at one size so the frames can become one animation. */
export async function renderGifFrames(images: Blob[], layout: FrameLayout, signal?: AbortSignal, onFrame?: (done: number) => void) {
  const { width, height, fit, background } = layout
  if (!images.length || images.length > CLIP_LIMITS.maxGifImages) throw new Error(`Add 1 to ${CLIP_LIMITS.maxGifImages} images.`)
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('The browser could not create a drawing canvas.')
  const frames: Blob[] = []
  for (const [index, image] of images.entries()) {
    throwIfAborted(signal)
    const bitmap = await createImageBitmap(image).catch(() => {
      throw new Error(`Image ${index + 1} could not be decoded by this browser.`)
    })
    try {
      context.clearRect(0, 0, width, height)
      if (background) {
        context.fillStyle = background
        context.fillRect(0, 0, width, height)
      }
      const scale = (fit === 'contain' ? Math.min : Math.max)(width / bitmap.width, height / bitmap.height)
      const drawWidth = bitmap.width * scale
      const drawHeight = bitmap.height * scale
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight)
    } finally {
      bitmap.close()
    }
    frames.push(await canvasToBlob(canvas, 'image/png'))
    onFrame?.(index + 1)
  }
  return frames
}
