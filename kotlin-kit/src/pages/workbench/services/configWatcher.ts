import type { HostBridge } from './host';

const CONFIG_NAMES = new Set([
  'build.gradle.kts', 'build.gradle', 'settings.gradle.kts', 'settings.gradle',
  'gradle.properties', 'local.properties', 'AndroidManifest.xml'
]);

function fileName(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(index + 1) : path;
}

export function createConfigWatcher(bridge: HostBridge, onExternalChange: () => void) {
  let stops: Array<() => Promise<void>> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let internalWriteAt = 0;
  let disposed = false;

  function markInternalWrite(): void {
    internalWriteAt = Date.now();
  }

  function schedule(dirs: string[], contextKey: string, delayMs = 500): void {
    if (disposed) return;
    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      void subscribe(Array.from(new Set(dirs.filter(Boolean))), contextKey);
    }, delayMs);
  }

  async function subscribe(dirs: string[], contextKey: string): Promise<void> {
    const gen = ++generation;
    const previous = stops;
    stops = [];
    await Promise.all(previous.map((stop) => stop().catch(() => undefined)));
    if (disposed || gen !== generation) return;

    const pending = dirs.slice(0, 2).map((dir) =>
      bridge.fs.watch(dir, { contextKey, recursive: false }, (event) => {
        const payload = event as unknown as { changes?: Array<{ path: string }>; error?: unknown };
        if (payload.error || !payload.changes) return;
        const relevant = payload.changes.some((change) => CONFIG_NAMES.has(fileName(change.path)));
        if (!relevant || Date.now() - internalWriteAt < 1500) return;
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = undefined;
          onExternalChange();
        }, 800);
      }).catch(() => null)
    );

    const resolved = await Promise.all(pending);
    const valid = resolved.filter((stop): stop is () => Promise<void> => typeof stop === 'function');
    if (disposed || gen !== generation) {
      await Promise.all(valid.map((stop) => stop().catch(() => undefined)));
      return;
    }
    stops = valid;
  }

  function dispose(): void {
    disposed = true;
    generation += 1;
    if (timer !== undefined) clearTimeout(timer);
    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    void Promise.all(stops.map((stop) => stop().catch(() => undefined)));
    stops = [];
  }

  return { markInternalWrite, schedule, dispose };
}
