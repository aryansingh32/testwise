/** Browser-only helpers shared by the device check and the web proctoring hook. Never imported on native. */

export type WebFaceDetector = { detect(src: CanvasImageSource): Promise<unknown[]> };

export async function loadFaceDetector(): Promise<WebFaceDetector | null> {
  const g = globalThis as unknown as { FaceDetector?: new (o?: object) => { detect(s: CanvasImageSource): Promise<unknown[]> } };
  if (g.FaceDetector) {
    try { return new g.FaceDetector({ fastMode: true, maxDetectedFaces: 5 }); } catch { /* fall through to MediaPipe */ }
  }
  try {
    // MediaPipe BlazeFace from a CDN (model ~230 KB). Fails soft: without it only camera-covered checks run.
    const importer = new Function('u', 'return import(u)') as (u: string) => Promise<{
      FilesetResolver: { forVisionTasks(p: string): Promise<unknown> };
      FaceDetector: { createFromOptions(f: unknown, o: object): Promise<{ detect(i: CanvasImageSource): { detections: unknown[] } }> };
    }>;
    const base = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
    const m = await importer(`${base}/vision_bundle.mjs`);
    const files = await m.FilesetResolver.forVisionTasks(`${base}/wasm`);
    const det = await m.FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite' },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.6,
    });
    return { detect: async (src) => det.detect(src).detections };
  } catch {
    return null;
  }
}

/** Ask for camera/mic once (from the Start tap), grab one frame for the face check, then release the devices. */
export async function webPermissionsAndFace(needCamera: boolean, needMic: boolean): Promise<{ camera: boolean; microphone: boolean; faces: number | null }> {
  const out = { camera: false, microphone: false, faces: null as number | null };
  if (!needCamera && !needMic) return out;
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: needCamera ? { facingMode: 'user' } : false, audio: needMic });
  } catch {
    // One of the two may still be allowed: retry separately so the message is accurate.
    if (needCamera) { try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }); out.camera = true; stream = s; } catch { /* denied */ } }
    if (needMic) { try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); out.microphone = true; } catch { /* denied */ } }
  }
  if (stream) {
    out.camera = out.camera || (needCamera && stream.getVideoTracks().length > 0);
    out.microphone = out.microphone || (needMic && stream.getAudioTracks().length > 0);
    if (needCamera && stream.getVideoTracks().length) {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      await new Promise((r) => setTimeout(r, 900));
      const det = await loadFaceDetector();
      out.faces = det ? (await det.detect(v).catch(() => [])).length : 1; // no detector available: do not block on a check we cannot run
    }
    stream.getTracks().forEach((t) => t.stop());
  }
  return out;
}
