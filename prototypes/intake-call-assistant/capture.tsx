// Capture check, for testing call equipment with fictional calls before any
// capture method is chosen. It records the staff side (a microphone) and the
// member side (call audio shared from a tab, app or the screen) separately,
// so each can be played back on its own. Everything stays in this browser
// tab: nothing is uploaded or saved, and closing the tab discards it.
//   npx vite --config prototypes/intake-call-assistant/vite.config.ts
//   then open http://localhost:5199/capture.html
import { createRoot } from 'react-dom/client';
import React, { useEffect, useRef, useState } from 'react';
import '@fontsource-variable/inter';
import '@/index.css';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type Side = 'staff' | 'member';
const SIDE_LABEL: Record<Side, string> = { staff: 'Staff side (microphone)', member: 'Member side (call audio)' };

interface Source {
  stream: MediaStream;
  level: number;
  peak: number;
  clip?: string;
}

function useLevel(stream: MediaStream | null, onLevel: (rms: number) => void) {
  useEffect(() => {
    if (!stream || !stream.getAudioTracks().length) return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let raf = 0;
    const tick = () => {
      analyser.getFloatTimeDomainData(buf);
      onLevel(Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      void ctx.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream]);
}

const Meter: React.FC<{ side: Side; source: Source | null; onLevel: (v: number) => void }> = ({ side, source, onLevel }) => {
  useLevel(source?.stream ?? null, onLevel);
  const pct = Math.min(100, Math.round((source?.level ?? 0) * 400));
  const heard = (source?.peak ?? 0) > 0.02;
  return (
    <div className="rounded-md border p-4">
      <div className="flex items-center gap-2">
        <span className="font-medium">{SIDE_LABEL[side]}</span>
        {source ? (
          heard ? (
            <Badge variant="outline" className="border-emerald-600 text-emerald-700">Sound detected</Badge>
          ) : (
            <Badge variant="outline" className="border-amber-600 text-amber-800">No sound yet</Badge>
          )
        ) : (
          <Badge variant="secondary">Not connected</Badge>
        )}
      </div>
      <div className="mt-3 h-3 w-full overflow-hidden rounded bg-muted" aria-label={`${SIDE_LABEL[side]} level`}>
        <div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      {source?.clip && <audio className="mt-3 w-full" controls src={source.clip} />}
    </div>
  );
};

const CaptureCheck: React.FC = () => {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState('');
  const [sources, setSources] = useState<Record<Side, Source | null>>({ staff: null, member: null });
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const recorders = useRef<MediaRecorder[]>([]);

  const setSource = (side: Side, s: Source | null) => setSources((all) => ({ ...all, [side]: s }));
  const setLevel = (side: Side) => (level: number) =>
    setSources((all) => (all[side] ? { ...all, [side]: { ...all[side]!, level, peak: Math.max(all[side]!.peak, level) } } : all));

  const connectMic = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: micId ? { deviceId: { exact: micId } } : true });
      setSource('staff', { stream, level: 0, peak: 0 });
      setMics((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'));
    } catch (e) {
      setError(`Microphone: ${(e as Error).message}`);
    }
  };

  const connectCall = async () => {
    setError('');
    try {
      const shared = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
      shared.getVideoTracks().forEach((t) => t.stop());
      if (!shared.getAudioTracks().length) {
        setError('Call audio: the shared window or screen has no audio. Share a tab or the whole screen with audio turned on.');
        return;
      }
      setSource('member', { stream: new MediaStream(shared.getAudioTracks()), level: 0, peak: 0 });
    } catch (e) {
      setError(`Call audio: ${(e as Error).message}`);
    }
  };

  const record = () => {
    recorders.current = (['staff', 'member'] as Side[]).flatMap((side) => {
      const src = sources[side];
      if (!src) return [];
      const chunks: Blob[] = [];
      const r = new MediaRecorder(src.stream);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => setSources((all) => (all[side] ? { ...all, [side]: { ...all[side]!, clip: URL.createObjectURL(new Blob(chunks, { type: r.mimeType })) } } : all));
      r.start();
      return [r];
    });
    setRecording(true);
    window.setTimeout(() => {
      recorders.current.forEach((r) => r.state !== 'inactive' && r.stop());
      setRecording(false);
    }, 20_000);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 sm:p-8">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Capture check</h1>
        <Badge variant="secondary">Fictional calls only</Badge>
        <Badge variant="outline">Nothing is saved</Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {mics.length > 1 && (
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={micId} onChange={(e) => setMicId(e.target.value)} aria-label="Microphone">
            <option value="">Default microphone</option>
            {mics.map((m) => (
              <option key={m.deviceId} value={m.deviceId}>
                {m.label || 'Microphone'}
              </option>
            ))}
          </select>
        )}
        <Button variant="outline" onClick={connectMic}>
          Connect microphone
        </Button>
        <Button variant="outline" onClick={connectCall}>
          Share call audio
        </Button>
        <Button className="ml-auto" disabled={recording || (!sources.staff && !sources.member)} onClick={record}>
          {recording ? 'Recording 20 seconds' : 'Record 20 seconds'}
        </Button>
      </div>

      {error && <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

      <Meter side="staff" source={sources.staff} onLevel={setLevel('staff')} />
      <Meter side="member" source={sources.member} onLevel={setLevel('member')} />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<CaptureCheck />);
