import { useQueryClient } from '@tanstack/react-query';
import { Camera, Radio, Square } from 'lucide-react';
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { Button, cx, ErrorBox } from './ui';
import { api, can } from '../lib/api';

/** Subscribes to the student's camera + mic over LiveKit after an admin opens live view. */
export default function LiveProctorVideo({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const screenRef = useRef<HTMLVideoElement>(null);
  const [hasScreen, setHasScreen] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState('Requesting the student’s camera…');
  const [error, setError] = useState<unknown>(null);
  const [captured, setCaptured] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const qc = useQueryClient();
  useEffect(() => {
    const room = new Room({ adaptiveStream: true });
    let cancelled = false;
    let joined = false;
    (async () => {
      try {
        const t = await api<{ url: string; token: string }>(`/v1/admin/proctor/sessions/${sessionId}/live`, { method: 'POST' });
        joined = true;
        if (cancelled) {
          void api(`/v1/admin/proctor/sessions/${sessionId}/live/stop`, { method: 'POST' }).catch(() => undefined);
          return;
        }
        room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (track.kind === Track.Kind.Video && track.source === Track.Source.ScreenShare) {
            if (screenRef.current) track.attach(screenRef.current);
            setHasScreen(true);
          } else if (track.kind === Track.Kind.Video && videoRef.current) track.attach(videoRef.current);
          if (track.kind === Track.Kind.Audio && audioRef.current) track.attach(audioRef.current);
          setState('Live');
        });
        room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
          track.detach();
          if (track.source === Track.Source.ScreenShare) setHasScreen(false);
        });
        room.on(RoomEvent.ParticipantDisconnected, () => {
          setHasScreen(false);
          setState('Student disconnected — waiting…');
        });
        room.on(RoomEvent.Disconnected, () => {
          setHasScreen(false);
          if (!cancelled) setState('Disconnected');
        });
        await room.connect(t.url, t.token);
        if (!cancelled) setState('Connected — waiting for the student’s phone to start streaming…');
      } catch (e) {
        if (!cancelled) {
          setError(e);
          setState('Connection failed');
        }
      }
    })();
    return () => {
      cancelled = true;
      void room.disconnect();
      if (joined) void api(`/v1/admin/proctor/sessions/${sessionId}/live/stop`, { method: 'POST' }).catch(() => undefined);
    };
  }, [sessionId]);

  async function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth || capturing) return;
    setCapturing(true);
    setError(null);
    try {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.drawImage(v, 0, 0);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
      if (!blob) throw new Error('Could not encode video frame');
      const fd = new FormData();
      fd.append('image', blob, 'capture.jpg');
      fd.append('message', 'Captured from live view');
      await api(`/v1/admin/proctor/sessions/${sessionId}/evidence`, { method: 'POST', body: fd });
      setCaptured(true);
      setTimeout(() => setCaptured(false), 2000);
      void qc.invalidateQueries({ queryKey: ['proctor-session', sessionId] });
    } catch (e) {
      setError(e);
    } finally {
      setCapturing(false);
    }
  }

  return (
    <div className="rounded-2xl bg-gray-900 p-2">
      <div className={cx('grid gap-2', hasScreen && 'sm:grid-cols-2')}>
        <div><p className="mb-1 text-[11px] font-semibold uppercase text-gray-300">Camera</p><video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full rounded-xl bg-black object-contain" /></div>
        <div className={hasScreen ? '' : 'hidden'}><p className="mb-1 text-[11px] font-semibold uppercase text-gray-300">Screen</p><video ref={screenRef} autoPlay playsInline muted className="aspect-video w-full rounded-xl bg-black object-contain" /></div>
      </div>
      <audio ref={audioRef} autoPlay />
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-200">
        <span className="flex min-w-0 w-full items-center gap-2 sm:w-auto sm:flex-1"><Radio size={14} className={state === 'Live' ? 'shrink-0 text-red-500' : 'shrink-0'} /> {state}</span>
        <span className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          {can('proctor.act') && <Button size="sm" variant="secondary" disabled={capturing} onClick={() => void capture()}><Camera size={14} /> {capturing ? 'Saving…' : captured ? 'Saved as evidence' : 'Capture evidence'}</Button>}
          <Button size="sm" variant="secondary" onClick={onClose}><Square size={14} /> Stop</Button>
        </span>
      </div>
      <ErrorBox error={error} />
      <p className="mt-1 text-[11px] text-gray-300">Your viewing is logged. The student sees a “proctor is watching” indicator.</p>
    </div>
  );
}
