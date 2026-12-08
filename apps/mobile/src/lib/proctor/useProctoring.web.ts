import { resolveFeatures, type ProctorFeatures, type ProctorFlagType, type ProctorMode, type PublicAppConfig } from '@testwise/shared';
import type { CameraView } from 'expo-camera';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, freshAccessToken } from '../api';
import { installId } from './identity';
import { disconnectLive, isLive, isScreenSharing, onLiveEvent, rejoinLive, resumeSource, type LiveSource } from './live.web';
import { loadFaceDetector } from './webMedia';

// Kept as a tiny indirection so the hook body reads the same as the native one.
import { useSession } from '../session';

/**
 * Browser proctoring (Metro picks this file on web instead of useProctoring.ts).
 *
 * A browser cannot read other apps or see screenshots, so this is a strict, layered deterrent:
 *  - tab hidden / window blur / fullscreen exit / second monitor / DevTools / print / PrintScreen & snip shortcuts
 *    each raise a flag with a webcam frame as evidence; the server's strict mode submits the attempt on the first one;
 *  - camera + microphone are read locally (face count, camera covered, loud/talking), never streamed;
 *  - copy, paste, right-click, text selection and save/print shortcuts are blocked during the test.
 * Detectors only REPORT; the server scores, warns, terminates (strictMode) and humans review in the admin panel.
 */

type Policy = PublicAppConfig['proctoring.policy'];

export interface ProctorWarning {
  messageEn: string;
  messageHi: string;
  fromProctor: boolean;
}

interface Options {
  attemptId: string;
  proctor: { mode: ProctorMode; status: string; liveRequested: boolean; features: ProctorFeatures | null } | null;
  running: boolean;
  camera: RefObject<CameraView | null>;
  getProgress(): { questionIndex: number | null; answered: number; marked: number };
  onWarning(w: ProctorWarning): void;
  onTerminated(reason: string): void;
}

export function useProctoring(o: Options) {
  const { config, user } = useSessionSafe();
  const policy: Policy | undefined = config?.['proctoring.policy'];
  const active = !!o.proctor && o.proctor.status === 'ACTIVE' && o.running && !!policy;
  const mode = o.proctor?.mode ?? 'OFF';
  const features: ProctorFeatures = o.proctor?.features ?? resolveFeatures(mode, {}, { speechDetection: true, objectDetection: true, requireScreenShare: false, liveEnabled: false, instantDisqualifyFlags: [], autoSubmitRules: [] });
  const streaming = features.liveStream;
  const wantsCamera = features.faceCheck || features.objectDetection || features.liveStream;
  const wantsMic = features.speech || features.liveStream;

  const [live, setLive] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [streamIssue, setStreamIssue] = useState<LiveSource | 'disconnected' | null>(null);
  const [faces, setFaces] = useState<number | null>(null);
  const opts = useRef(o);
  useEffect(() => { opts.current = o; });
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const facesRef = useRef<number | null>(null);
  const noiseRef = useRef<number | null>(null);
  const endedRef = useRef(false);

  const frame = useCallback(async (): Promise<Blob | null> => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    const c = document.createElement('canvas');
    const scale = Math.min(1, 480 / v.videoWidth);
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.5));
  }, []);

  const post = useCallback(async (path: string, form: FormData) => {
    const token = await freshAccessToken();
    await fetch(`${API_URL}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token ?? ''}` }, body: form });
  }, []);

  const lastFlag = useRef<Record<string, number>>({});
  const flag = useCallback((type: ProctorFlagType, confidence: number | null, details: Record<string, unknown> = {}, withFrame = true, dedupeMs = 1500) => {
    if (endedRef.current) return;
    const key = `${type}:${String(details.reason ?? '')}`;
    const now = Date.now();
    // The same browser event often fires several signals at once (hidden + blur); one flag is enough.
    if (lastFlag.current[type] && now - lastFlag.current[type] < dedupeMs) return;
    lastFlag.current[type] = now;
    void (async () => {
      const payload = { type, confidence, details: { ...details, key }, clientAt: new Date().toISOString() };
      const form = new FormData();
      form.append('data', JSON.stringify(payload));
      const shot = withFrame ? await frame() : null;
      if (shot) form.append('evidence', shot, 'evidence.jpg');
      await post(`/v1/proctor/attempts/${opts.current.attemptId}/flags`, form).catch(() => undefined);
    })();
  }, [frame, post]);

  // ---- Browser behaviour: tab, focus, fullscreen, display, keys, clipboard ----
  useEffect(() => {
    if (!active) return;
    const d = document;
    const on = <K extends keyof DocumentEventMap>(t: K, fn: (e: DocumentEventMap[K]) => void, target: Document | Window = d) => {
      (target as Document).addEventListener(t, fn as EventListener, true);
      return () => (target as Document).removeEventListener(t, fn as EventListener, true);
    };
    const offs: (() => void)[] = [];
    const started = Date.now();
    // Small grace so the page's own startup (fullscreen request, permission prompt closing) is not blamed on the student.
    const armed = () => Date.now() - started > 2500;

    offs.push(on('visibilitychange', () => { if (d.visibilityState === 'hidden' && armed()) flag('APP_SWITCH', 1, { reason: 'tab_hidden' }); }));
    offs.push(on('blur' as keyof DocumentEventMap, () => { if (armed() && d.visibilityState === 'visible') flag('APP_SWITCH', 1, { reason: 'window_blur' }); }, window));
    offs.push(on('fullscreenchange', () => { if (!d.fullscreenElement && armed() && d.fullscreenEnabled && fullscreenWasOn.current) flag('APP_SWITCH', 1, { reason: 'fullscreen_exit' }); }));
    const fullscreenWasOn = { current: !!d.fullscreenElement };
    const fsWatch = setInterval(() => { if (d.fullscreenElement) fullscreenWasOn.current = true; }, 500);

    offs.push(on('keydown', (e) => {
      const k = e.key;
      const mod = e.ctrlKey || e.metaKey;
      const snip = k === 'PrintScreen' || (e.metaKey && e.shiftKey && ['3', '4', '5', 's', 'S'].includes(k)) || (e.shiftKey && e.metaKey === false && e.key === 'S' && e.getModifierState?.('Meta'));
      if (snip) { e.preventDefault(); flag('SCREENSHOT', 1, { reason: 'screenshot_key', key: k }); return; }
      if (k === 'F12' || (mod && e.shiftKey && ['I', 'i', 'J', 'j', 'C', 'c'].includes(k)) || (mod && ['u', 'U'].includes(k))) { e.preventDefault(); flag('APP_TAMPERED', 1, { reasons: ['developer tools shortcut'] }); return; }
      if (mod && ['p', 'P', 's', 'S', 'c', 'C', 'v', 'V', 'x', 'X', 'a', 'A'].includes(k)) e.preventDefault();
    }));
    offs.push(on('keyup', (e) => { if (e.key === 'PrintScreen') flag('SCREENSHOT', 1, { reason: 'screenshot_key', key: e.key }); }));
    offs.push(on('beforeprint' as keyof DocumentEventMap, () => flag('SCREENSHOT', 1, { reason: 'print' }), window));
    for (const t of ['contextmenu', 'copy', 'cut', 'paste', 'dragstart', 'selectstart'] as const) offs.push(on(t, (e) => e.preventDefault()));

    const style = d.createElement('style');
    style.textContent = 'body,*{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}input,textarea{-webkit-user-select:text!important;user-select:text!important}@media print{body{display:none!important}}';
    d.head.appendChild(style);

    // Second monitor (Chromium) and DevTools docked to the window.
    const screenObj = window.screen as Screen & { isExtended?: boolean };
    const watch = setInterval(() => {
      if (!armed()) return;
      if (screenObj.isExtended) flag('EXTERNAL_DISPLAY', 1, { count: 2 }, true, 60_000);
      const wide = window.outerWidth - window.innerWidth > 200;
      const tall = window.outerHeight - window.innerHeight > 260;
      if ((wide || tall) && !d.fullscreenElement && window.innerWidth > 900) flag('APP_TAMPERED', 1, { reasons: ['developer tools open'] }, true, 60_000);
    }, 2000);

    // Ask for fullscreen again on the first tap when the browser dropped it on navigation (needs a user gesture).
    const enter = () => { if (d.fullscreenEnabled && !d.fullscreenElement) void d.documentElement.requestFullscreen().catch(() => undefined); };
    enter();
    d.addEventListener('pointerdown', enter, { once: true });

    return () => {
      offs.forEach((f) => f());
      clearInterval(watch);
      clearInterval(fsWatch);
      d.head.removeChild(style);
      if (d.fullscreenElement) void d.exitFullscreen().catch(() => undefined);
    };
  }, [active, flag]);

  // ---- Camera + microphone (local analysis only; skipped when LiveKit owns the stream) ----
  useEffect(() => {
    if (!active || !policy || (!wantsCamera && !wantsMic) || streaming) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    const timers: ReturnType<typeof setInterval>[] = [];
    const box = document.createElement('div');
    box.setAttribute('data-proctor-preview', '1');
    box.style.cssText = 'position:fixed;right:10px;bottom:10px;width:112px;height:84px;border-radius:12px;overflow:hidden;z-index:2147483000;border:2px solid #16A34A;background:#000;box-shadow:0 4px 14px rgba(0,0,0,.35);pointer-events:none';
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = 'width:100%;height:100%;object-fit:cover;transform:scaleX(-1)';
    const badge = document.createElement('div');
    badge.textContent = 'CAMERA ON';
    badge.style.cssText = 'position:absolute;left:4px;top:4px;font:700 9px system-ui;color:#fff;background:rgba(0,0,0,.55);padding:2px 5px;border-radius:6px';
    box.append(video, badge);
    if (wantsCamera) document.body.appendChild(box);
    videoRef.current = video;

    const dead = (reason: string, type: ProctorFlagType = 'CAMERA_STOPPED') => { if (!stopped) flag(type, 1, { reasons: [reason] }, false, 30_000); };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: wantsCamera ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false, audio: wantsMic ? { echoCancellation: true, noiseSuppression: false } : false });
      } catch {
        dead('permission denied', 'PERMISSION_REVOKED');
        return;
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      for (const t of stream.getTracks()) {
        t.addEventListener('ended', () => dead(t.kind === 'video' ? 'camera stopped' : 'microphone stopped', t.kind === 'video' ? 'CAMERA_STOPPED' : 'PERMISSION_REVOKED'));
        t.addEventListener('mute', () => { if (t.kind === 'video') dead('camera blocked', 'CAMERA_BLOCKED'); });
      }
      if (wantsCamera) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }

      // Microphone level: loud surroundings or talking for several seconds.
      if (wantsMic && stream.getAudioTracks().length) {
        try {
          const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          audioCtx = new AC();
          const an = audioCtx.createAnalyser();
          an.fftSize = 512;
          audioCtx.createMediaStreamSource(stream).connect(an);
          const buf = new Uint8Array(an.fftSize);
          let loudSince: number | null = null;
          timers.push(setInterval(() => {
            an.getByteTimeDomainData(buf);
            let sum = 0;
            for (const b of buf) sum += ((b - 128) / 128) ** 2;
            const level = Math.min(10, Math.sqrt(sum / buf.length) * 40); // ~0..10 like the native scale
            noiseRef.current = level;
            if (level >= policy.noiseLevel) {
              loudSince ??= Date.now();
              if (Date.now() - loudSince >= policy.noiseSeconds * 1000) flag('BACKGROUND_NOISE', Math.min(1, level / 10), { level: Math.round(level * 10) / 10 }, true, 60_000);
            } else loudSince = null;
          }, 500));
        } catch { /* no audio analysis; camera checks still run */ }
      }

      if (!wantsCamera) return;
      const detector = features.faceCheck ? await loadFaceDetector() : null;
      let missingSince: number | null = null;
      let lastSnap = 0;
      let busy = false;
      timers.push(setInterval(async () => {
        if (stopped || busy || video.readyState < 2) return;
        busy = true;
        try {
          const now = Date.now();
          // Covered / black camera: mean brightness of a tiny frame.
          const c = document.createElement('canvas');
          c.width = 32; c.height = 24;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx?.drawImage(video, 0, 0, 32, 24);
          const px = ctx?.getImageData(0, 0, 32, 24).data;
          if (px) {
            let lum = 0;
            for (let i = 0; i < px.length; i += 4) lum += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
            if (lum / (px.length / 4) < 12) flag('CAMERA_BLOCKED', 0.9, { reasons: ['camera covered or dark'] }, false, 30_000);
          }
          if (detector) {
            const found = await detector.detect(video);
            facesRef.current = found.length;
            setFaces(found.length);
            missingSince = found.length === 0 ? missingSince ?? now : null;
            if (missingSince && now - missingSince >= policy.faceMissingSeconds * 1000) flag('FACE_MISSING', 0.9, { faces: 0, durationSec: Math.round((now - missingSince) / 1000) }, true, 30_000);
            if (found.length > 1) flag('MULTIPLE_FACES', 0.9, { faces: found.length }, true, 30_000);
          }
          if (now - lastSnap >= policy.wallSnapshotSeconds * 1000) {
            lastSnap = now;
            const shot = await frame();
            if (shot) {
              const form = new FormData();
              form.append('image', shot, 's.jpg');
              if (facesRef.current !== null) form.append('faces', String(facesRef.current));
              void post(`/v1/proctor/attempts/${opts.current.attemptId}/snapshot`, form).catch(() => undefined);
            }
          }
        } catch { /* a single failed frame is not a violation */ } finally {
          busy = false;
        }
      }, Math.max(1, policy.faceCheckIntervalSeconds) * 1000));
    })();

    return () => {
      stopped = true;
      timers.forEach(clearInterval);
      stream?.getTracks().forEach((t) => t.stop());
      void audioCtx?.close().catch(() => undefined);
      videoRef.current = null;
      box.remove();
    };
  }, [active, policy, wantsCamera, wantsMic, features.faceCheck, flag, frame, post, streaming]);

  // ---- Socket: heartbeat, warnings, termination ----
  useEffect(() => {
    if (!active || !policy) return;
    let stopped = false;
    const socket: Socket = io(`${API_URL}/proctor`, {
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 1000,
      auth: (cb) => { void freshAccessToken().then((token) => cb({ token, attemptId: opts.current.attemptId })); },
    });
    socket.on('proctor:warning', (w: ProctorWarning) => opts.current.onWarning(w));
    socket.on('proctor:terminated', (e: { reason: string }) => { endedRef.current = true; opts.current.onTerminated(e.reason); });
    const beat = async () => {
      if (stopped) return;
      const p = opts.current.getProgress();
      socket.timeout(5000).emit(
        'hb',
        { appState: document.visibilityState === 'visible' && document.hasFocus() ? 'active' : 'background', ...p, faces: facesRef.current, noiseLevel: noiseRef.current, deviceId: await installId() },
        (err: unknown, ack?: { status?: string }) => {
          if (err || !ack) return;
          if (ack.status && ack.status !== 'ACTIVE') { endedRef.current = true; opts.current.onTerminated('session ended'); }
        },
      );
    };
    void beat();
    const timer = setInterval(() => void beat(), Math.max(5, policy.heartbeatSeconds) * 1000);
    return () => { stopped = true; clearInterval(timer); socket.disconnect(); };
  }, [active, policy]);

  // ---- Streaming to proctors (LIVE on web): track health and rejoin if disconnected ----
  useEffect(() => {
    if (!active || !streaming) return;
    let stopped = false;
    const sources = { camera: true, microphone: true, screen: features.screenShare };
    const sync = () => {
      setLive(isLive());
      setSharing(isScreenSharing());
    };
    if (!isLive()) {
      void rejoinLive(opts.current.attemptId, sources)
        .then((r) => {
          if (!stopped) {
            if (!r.ok) setStreamIssue(r.failed === 'connect' ? 'disconnected' : r.failed);
            sync();
          }
        })
        .catch(() => {
          if (!stopped) setStreamIssue('disconnected');
        });
    }
    sync();
    const off = onLiveEvent((e) => {
      if (e.type === 'stopped') {
        setStreamIssue(e.source);
        flag(e.source === 'screen' ? 'SCREEN_SHARE_STOPPED' : 'CAMERA_STOPPED', 1, { reasons: [e.source] });
      } else if (e.type === 'disconnected') setStreamIssue('disconnected');
      else setStreamIssue(null);
      sync();
    });
    return () => {
      stopped = true;
      off();
      void disconnectLive();
    };
  }, [active, streaming, features.screenShare, flag]);

  const resumeStream = useCallback(async () => {
    const issue = streamIssue;
    if (!issue) return;
    if (issue === 'disconnected') {
      const r = await rejoinLive(opts.current.attemptId, { camera: true, microphone: true, screen: features.screenShare });
      if (r.ok) {
        setStreamIssue(null);
        setLive(isLive());
        setSharing(isScreenSharing());
      }
      return;
    }
    if (await resumeSource(issue)) {
      setStreamIssue(null);
      setSharing(isScreenSharing());
    }
  }, [streamIssue, features.screenShare]);

  void user;
  return { live, sharing, faces, active, streamIssue, resumeStream, features };
}
function useSessionSafe() {
  return useSession();
}
