// Google MediaPipe pose tracking, running on the phone. Camera pictures never leave it.
let ready = null;
const at = (f) => new URL('vendor/' + f, import.meta.url).href;
async function bytes(url, onPart) {
  const r = await fetch(url); if (!r.ok) throw new Error('download ' + r.status);
  const reader = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; onPart?.(n); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
export function loadPose(onProgress = () => {}) {
  ready ??= (async () => {
    onProgress(0);
    const [{ PoseLandmarker }, model] = await Promise.all([import('./vendor/vision_bundle.mjs'), bytes(at('pose_landmarker_full.task'), (n) => onProgress(n / 9398198))]);
    const files = { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') };
    let last = 0;
    const make = (delegate, runningMode = 'VIDEO') => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode, numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    let lm, on = 'graphics chip';
    try {
      lm = await make('GPU');
      const c = document.createElement('canvas'); c.width = c.height = 192; c.getContext('2d').fillRect(0, 0, 192, 192);
      lm.detectForVideo(c, ++last); // one blank picture: proves the graphics chip works and gets the slow first run out of the way
    } catch { try { lm?.close(); } catch {} lm = await make('CPU'); on = 'main chip'; }
    return { on, detect(src, t) { t = Math.max(last + 1, Math.round(t)); last = t; const r = lm.detectForVideo(src, t); return { n: r.landmarks[0] || null, W: r.worldLandmarks[0] || null }; } };
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
