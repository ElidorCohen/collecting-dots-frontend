type Reply = { id: number; bitmap?: ImageBitmap; failed?: boolean }
type Pending = { resolve: (bitmap: ImageBitmap | undefined) => void; reject: () => void }

let pool: { worker: Worker; pending: Map<number, Pending> }[] | null | undefined
let lastId = 0

// Two workers: the next frames decode side by side, and both films share them
function workers() {
  if (pool !== undefined) return pool
  if (typeof Worker === "undefined" || typeof createImageBitmap === "undefined") return pool = null
  try {
    pool = [0, 1].map(() => {
      const worker = new Worker(new URL("./frame-decoder.worker.ts", import.meta.url))
      const pending = new Map<number, Pending>()
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        const request = pending.get(data.id)
        pending.delete(data.id)
        if (!request) data.bitmap?.close()
        else if (data.failed) request.reject()
        else request.resolve(data.bitmap)
      }
      worker.onerror = () => { pending.forEach(request => request.reject()); pending.clear() }
      return { worker, pending }
    })
  } catch { pool = null }
  return pool ?? null
}

/** False where the browser has no workers or ImageBitmap: the film then keeps plain images. */
export const canDecodeFrames = () => Boolean(workers())

// The same frame always goes to the same worker, which holds its downloaded file
function ask(index: number, request: { url: string; load?: boolean; width?: number; height?: number }) {
  return new Promise<ImageBitmap | undefined>((resolve, reject) => {
    const list = workers()
    if (!list) { reject(new Error("No decoder")); return }
    const { worker, pending } = list[index % list.length], id = ++lastId
    pending.set(id, { resolve, reject: () => reject(new Error("Frame failed")) })
    worker.postMessage({ id, ...request })
  })
}

/** Downloads a frame without decoding it. */
export const loadFrame = (index: number, url: string) => ask(index, { url, load: true })
/** A frame ready to draw, at its own size or scaled down. The caller closes it. */
export const decodeFrame = (index: number, url: string, size?: { width: number; height: number }) => ask(index, { url, ...size }) as Promise<ImageBitmap>
