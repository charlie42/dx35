/// <reference lib="webworker" />

import type * as OrtModule from 'onnxruntime-web';

interface InitRequest {
  type: 'init';
  modelBuffer: ArrayBuffer;
}

interface InferRequest {
  type: 'infer';
  id: number;
  data: Float32Array;
  width: number;
  height: number;
}

type WorkerRequest = InitRequest | InferRequest;

let ortRef: typeof OrtModule | null = null;
let session: OrtModule.InferenceSession | null = null;
let activeProvider: 'webgpu' | 'wasm' = 'wasm';

async function loadOrt(): Promise<typeof OrtModule> {
  if (ortRef) return ortRef;
  const ort = await import('onnxruntime-web');
  // Single-threaded WASM works everywhere without requiring COOP/COEP headers
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ortRef = ort;
  return ort;
}

async function initSession(modelBuffer: ArrayBuffer): Promise<'webgpu' | 'wasm'> {
  const ort = await loadOrt();
  const bytes = new Uint8Array(modelBuffer);

  // Try WebGPU alone first so activeProvider accurately reflects the real backend
  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  if (hasWebGpu) {
    try {
      session = await ort.InferenceSession.create(bytes, {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'all',
      });
      activeProvider = 'webgpu';
      return activeProvider;
    } catch {
      // Fall through to pure WASM provider
    }
  }

  session = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  activeProvider = 'wasm';
  return activeProvider;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      const provider = await initSession(msg.modelBuffer);
      self.postMessage({ type: 'ready', provider });
      return;
    }

    if (msg.type === 'infer') {
      if (!session || !ortRef) {
        throw new Error('GeoCalib ONNX session is not initialized.');
      }
      const inputTensor = new ortRef.Tensor('float32', msg.data, [1, 3, msg.height, msg.width]);
      let outputs: OrtModule.InferenceSession.OnnxValueMapType | null = null;
      try {
        outputs = await session.run({ image: inputTensor });
        const upField = new Float32Array(outputs.up_field.data as Float32Array);
        const upConfidence = new Float32Array(outputs.up_confidence.data as Float32Array);
        const latitudeField = new Float32Array(outputs.latitude_field.data as Float32Array);
        const latitudeConfidence = new Float32Array(
          outputs.latitude_confidence.data as Float32Array
        );

        self.postMessage(
          {
            type: 'result',
            id: msg.id,
            provider: activeProvider,
            width: msg.width,
            height: msg.height,
            upField,
            upConfidence,
            latitudeField,
            latitudeConfidence,
          },
          [upField.buffer, upConfidence.buffer, latitudeField.buffer, latitudeConfidence.buffer]
        );
      } finally {
        inputTensor.dispose();
        if (outputs) {
          for (const tensor of Object.values(outputs)) {
            tensor.dispose();
          }
        }
      }
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      id: msg.type === 'infer' ? msg.id : -1,
      message: err instanceof Error ? err.message : 'GeoCalib inference failed',
    });
  }
};
