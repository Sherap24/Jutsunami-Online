type Paths = { wasm: string; hand: string; pose: string }
export const paths: Paths = import.meta.env.VISION_PATHS

let started = false

/** Fetch hand tracking while the player sets up, so enabling the camera is quicker. */
export function preloadVision() {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  if (started || connection?.saveData) return
  started = true
  const wasm = paths.wasm + '/vision_wasm_module_internal'
  for (const url of [wasm + '.js', wasm + '.wasm', paths.hand]) void preload(url)
}

async function preload(url: string) {
  const controller = new AbortController()
  try {
    const response = await fetch(url, { priority: 'low', signal: controller.signal })
    // Without a long-lived cache entry the camera would download the file again.
    if (!response.ok || !response.headers.get('cache-control')?.includes('immutable'))
      return controller.abort()
    // The browser only keeps a response that was read to the end.
    const reader = response.body?.getReader()
    while (reader && !(await reader.read()).done);
  } catch {
    // Only a head start. The camera loads these files itself and reports failures.
  }
}
