import type { AutoPerspectiveMode, GeometryState } from '../../types/geometry';
import { clamp } from '../../utils/math';
import { type AutoPerspectiveSolution, refineHorizontalYawFromLines } from './classicalAuto';
import { type GeoCalibCalibration, solveGeoCalibFields } from './geocalibSolver';
import { extractGeoCalibInput, extractOrientedGrayBuffer } from './imageBuffer';

/** Official deterministic Apache-2.0 ONNX export of cvg/GeoCalib (pinhole weights, 118 MB). */
export const GEOCALIB_MODEL_URL =
  'https://huggingface.co/mprib/geocalib-fields-onnx/resolve/main/geocalib_fields.onnx';

const IDB_NAME = 'dx35-ai-models';
const IDB_STORE = 'models';
const IDB_KEY = 'geocalib-fields-v1';

export type AiModelStatus =
  | { state: 'idle'; cached: boolean }
  | { state: 'downloading'; loadedBytes: number; totalBytes: number }
  | { state: 'initializing' }
  | { state: 'ready'; provider: 'webgpu' | 'wasm' }
  | { state: 'error'; message: string };

interface WorkerResultMessage {
  type: 'result';
  id: number;
  provider: 'webgpu' | 'wasm';
  width: number;
  height: number;
  upField: Float32Array;
  upConfidence: Float32Array;
  latitudeField: Float32Array;
  latitudeConfidence: Float32Array;
}

interface WorkerReadyMessage {
  type: 'ready';
  provider: 'webgpu' | 'wasm';
}

interface WorkerErrorMessage {
  type: 'error';
  id: number;
  message: string;
}

type WorkerResponse = WorkerReadyMessage | WorkerResultMessage | WorkerErrorMessage;

function openModelDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function readCachedModel(): Promise<ArrayBuffer | null> {
  const db = await openModelDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
    req.onsuccess = () => {
      const val = req.result;
      resolve(val instanceof ArrayBuffer && val.byteLength > 1_000_000 ? val : null);
    };
    req.onerror = () => resolve(null);
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
    tx.onabort = () => db.close();
  });
}

async function writeCachedModel(buffer: ArrayBuffer): Promise<void> {
  const db = await openModelDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(buffer, IDB_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
    tx.onabort = () => {
      db.close();
      resolve();
    };
  });
}

export async function isGeoCalibCached(): Promise<boolean> {
  const db = await openModelDb();
  if (!db) return false;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).count(IDB_KEY);
    req.onsuccess = () => resolve(req.result > 0);
    req.onerror = () => resolve(false);
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
    tx.onabort = () => db.close();
  });
}

export async function clearGeoCalibCache(): Promise<void> {
  disposeGeoCalibWorker();
  const db = await openModelDb();
  if (!db) return;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(IDB_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
    tx.onabort = () => {
      db.close();
      resolve();
    };
  });
}

async function downloadGeoCalibModel(
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const resp = await fetch(GEOCALIB_MODEL_URL, { mode: 'cors', signal });
  if (!resp.ok) {
    throw new Error(`Failed to download GeoCalib model (HTTP ${resp.status})`);
  }

  const contentLength = Number(resp.headers.get('content-length') || 118_215_707);
  if (!resp.body) {
    const buf = await resp.arrayBuffer();
    onProgress?.(buf.byteLength, buf.byteLength);
    return buf;
  }

  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onProgress?.(loaded, Math.max(contentLength, loaded));
    }
  }

  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

let worker: Worker | null = null;
let initPromise: Promise<'webgpu' | 'wasm'> | null = null;
let nextInferId = 1;
const pendingInfer = new Map<
  number,
  { resolve: (res: WorkerResultMessage) => void; reject: (err: Error) => void }
>();

export function disposeGeoCalibWorker(reason = 'GeoCalib worker disposed'): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  initPromise = null;
  const err = new Error(reason);
  for (const [, p] of pendingInfer) {
    p.reject(err);
  }
  pendingInfer.clear();
}

async function ensureGeoCalibSession(
  onStatus?: (status: AiModelStatus) => void,
  signal?: AbortSignal
): Promise<'webgpu' | 'wasm'> {
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    let modelBuffer = await readCachedModel();
    if (!modelBuffer) {
      onStatus?.({ state: 'downloading', loadedBytes: 0, totalBytes: 118_215_707 });
      modelBuffer = await downloadGeoCalibModel((loaded, total) => {
        onStatus?.({ state: 'downloading', loadedBytes: loaded, totalBytes: total });
      }, signal);
      // Persist to IndexedDB before transferring ownership to the worker (avoids an extra 118 MB copy)
      await writeCachedModel(modelBuffer);
    }

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    onStatus?.({ state: 'initializing' });

    const w = new Worker(new URL('./geocalibWorker.ts', import.meta.url), { type: 'module' });
    worker = w;

    const provider = await new Promise<'webgpu' | 'wasm'>((resolve, reject) => {
      let initialized = false;
      const failWorker = (message: string) => {
        if (!initialized) {
          reject(new Error(message));
        }
        disposeGeoCalibWorker(message);
      };

      w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const data = ev.data;
        if (data.type === 'ready') {
          initialized = true;
          resolve(data.provider);
        } else if (data.type === 'result') {
          const entry = pendingInfer.get(data.id);
          if (entry) {
            pendingInfer.delete(data.id);
            entry.resolve(data);
          }
        } else if (data.type === 'error') {
          if (data.id === -1) {
            failWorker(data.message);
          } else {
            const entry = pendingInfer.get(data.id);
            if (entry) {
              pendingInfer.delete(data.id);
              entry.reject(new Error(data.message));
            }
          }
        }
      };

      w.onerror = (e) => {
        failWorker(e.message || 'GeoCalib worker crashed');
      };
      w.onmessageerror = () => {
        failWorker('GeoCalib worker message error');
      };

      w.postMessage({ type: 'init', modelBuffer }, [modelBuffer]);
    });

    onStatus?.({ state: 'ready', provider });
    return provider;
  })();

  try {
    return await initPromise;
  } catch (err) {
    disposeGeoCalibWorker();
    if (!(err instanceof DOMException && err.name === 'AbortError')) {
      const message = err instanceof Error ? err.message : 'Failed to initialize GeoCalib AI';
      onStatus?.({ state: 'error', message });
    }
    throw err;
  }
}

async function runGeoCalibInference(
  source: HTMLImageElement | HTMLCanvasElement,
  g: Pick<GeometryState, 'rotate90' | 'flipH' | 'flipV'>,
  onStatus?: (status: AiModelStatus) => void,
  signal?: AbortSignal
): Promise<{ calibration: GeoCalibCalibration; provider: 'webgpu' | 'wasm' }> {
  const provider = await ensureGeoCalibSession(onStatus, signal);
  const activeWorker = worker;
  if (!activeWorker) {
    throw new Error('GeoCalib worker is not ready.');
  }

  const tensor = extractGeoCalibInput(source, g, 320);
  const id = nextInferId++;

  const result = await new Promise<WorkerResultMessage>((resolve, reject) => {
    pendingInfer.set(id, { resolve, reject });
    activeWorker.postMessage(
      {
        type: 'infer',
        id,
        data: tensor.data,
        width: tensor.width,
        height: tensor.height,
      },
      [tensor.data.buffer]
    );
  });

  const calibration = solveGeoCalibFields({
    width: result.width,
    height: result.height,
    upField: result.upField,
    upConfidence: result.upConfidence,
    latitudeField: result.latitudeField,
    latitudeConfidence: result.latitudeConfidence,
  });

  return { calibration, provider: result.provider ?? provider };
}

/**
 * Full Hybrid AI Auto-Perspective:
 *   1. Runs local GeoCalib ONNX (WebGPU/WASM) to recover semantic gravity (roll, pitch) + focal length.
 *   2. For 'full' or high-confidence 'auto', layers classical LSD horizontal vanishing-point refinement
 *      on top of GeoCalib's gravity-leveled frame to solve horizontal facade keystone (yaw).
 */
export async function solveGeoCalibAutoPerspective(
  source: HTMLImageElement | HTMLCanvasElement,
  baseGeometry: GeometryState,
  mode: AutoPerspectiveMode,
  includeHybridHorizontal: boolean,
  onStatus?: (status: AiModelStatus) => void,
  signal?: AbortSignal
): Promise<{ solution: AutoPerspectiveSolution; provider: 'webgpu' | 'wasm' }> {
  const { calibration, provider } = await runGeoCalibInference(
    source,
    baseGeometry,
    onStatus,
    signal
  );

  const rotate = calibration.rotate;
  const rawPitch = calibration.vertical;
  const focalNorm = calibration.focalNorm;

  if (mode === 'level') {
    return {
      provider,
      solution: {
        rotate,
        vertical: 0,
        horizontal: 0,
        focalNorm,
        confidence: calibration.confidence,
        lineCount: 0,
        verticalLines: 0,
        horizontalLines: 0,
        engine: 'ai',
      },
    };
  }

  if (mode === 'vertical') {
    return {
      provider,
      solution: {
        rotate,
        vertical: clamp(rawPitch, -30, 30),
        horizontal: 0,
        focalNorm,
        confidence: calibration.confidence,
        lineCount: 0,
        verticalLines: 0,
        horizontalLines: 0,
        engine: 'ai',
      },
    };
  }

  // 'auto' or 'full': optionally refine horizontal keystone (yaw) using classical horizontal lines
  let horizontal = 0;
  let horizontalLines = 0;
  let usedHybrid = false;

  const pitchForYaw =
    mode === 'full'
      ? clamp(rawPitch, -30, 30)
      : Math.abs(rawPitch) > 16
        ? Math.sign(rawPitch) * (16 + (Math.abs(rawPitch) - 16) * 0.6)
        : rawPitch * 0.94;

  if (includeHybridHorizontal) {
    const gray = extractOrientedGrayBuffer(source, baseGeometry, 440);
    const preRectified: GeometryState = {
      ...baseGeometry,
      rotate,
      vertical: pitchForYaw,
      horizontal: 0,
      focalNorm,
    };
    const yawRes = refineHorizontalYawFromLines(
      gray.data,
      gray.width,
      gray.height,
      preRectified,
      source.width,
      source.height
    );
    horizontalLines = yawRes.horizontalLines;
    if (Math.abs(yawRes.horizontal) > 0.25) {
      horizontal =
        mode === 'full'
          ? clamp(yawRes.horizontal, -25, 25)
          : yawRes.confidence > 0.55 && Math.abs(yawRes.horizontal) <= 14
            ? Math.round(yawRes.horizontal * 0.65 * 100) / 100
            : 0;
      if (Math.abs(horizontal) > 0.1) usedHybrid = true;
    }
  }

  return {
    provider,
    solution: {
      rotate,
      vertical: Math.round(pitchForYaw * 100) / 100,
      horizontal,
      focalNorm,
      confidence: calibration.confidence,
      lineCount: horizontalLines,
      verticalLines: 0,
      horizontalLines,
      engine: usedHybrid ? 'hybrid' : 'ai',
    },
  };
}
