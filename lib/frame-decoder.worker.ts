// Fetches and decodes the phone films' still frames off the main thread (lib/scroll-frames).
// Safari throws away the decoded copy of an <img> it has not shown for a moment and decodes it again, on the
// main thread, in the middle of a scroll. An ImageBitmap made here arrives ready to draw and stays that way.
type Request = { id: number; url: string; width?: number; height?: number; load?: boolean }

const files = new Map<string, Promise<Blob>>()
const file = (url: string) => {
  let blob = files.get(url)
  if (!blob) {
    blob = fetch(url).then(response => { if (!response.ok) throw new Error(String(response.status)); return response.blob() })
    // A failed download may be asked for again
    blob.catch(() => files.delete(url))
    files.set(url, blob)
  }
  return blob
}
const scope = self as unknown as { onmessage: (event: MessageEvent<Request>) => void; postMessage(message: unknown, transfer?: Transferable[]): void }

scope.onmessage = async ({ data: { id, url, width, height, load } }) => {
  try {
    const blob = await file(url)
    if (load) { scope.postMessage({ id }); return }
    const bitmap = width && height
      ? await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: "medium" })
      : await createImageBitmap(blob)
    scope.postMessage({ id, bitmap }, [bitmap])
  } catch {
    scope.postMessage({ id, failed: true })
  }
}

export {}
