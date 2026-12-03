import { useEffect, useRef, useState } from 'react';
import { paymatesApi } from '../api';

type Phase = 'idle' | 'connecting' | 'recording' | 'transcribing';

interface Recording {
  abort: AbortController;
  stream?: MediaStream;
  recorder?: MediaRecorder;
  peer?: RTCPeerConnection;
  channel?: RTCDataChannel;
  chunks: Blob[];
  partial: string;
  events: Set<string>;
  frame?: number;
  limit?: ReturnType<typeof setTimeout>;
  fallback?: ReturnType<typeof setTimeout>;
  waitingForFinal: boolean;
}

function dispose(recording: Recording) {
  recording.abort.abort();
  clearTimeout(recording.limit);
  clearTimeout(recording.fallback);
  if (recording.frame !== undefined) cancelAnimationFrame(recording.frame);
  if (recording.recorder) {
    recording.recorder.onstop = null;
    recording.recorder.ondataavailable = null;
    if (recording.recorder.state !== 'inactive') recording.recorder.stop();
  }
  recording.stream?.getTracks().forEach((track) => track.stop());
  recording.channel?.close();
  recording.peer?.close();
}

export function AgentMic({ disabled, onStart, onTranscript }: {
  disabled: boolean;
  onStart: () => void;
  onTranscript: (text: string, final: boolean) => void;
}) {
  const active = useRef<Recording | null>(null);
  const callback = useRef(onTranscript);
  callback.current = onTranscript;
  const [phase, setPhase] = useState<Phase>('idle');
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');

  useEffect(() => () => {
    if (active.current) dispose(active.current);
    active.current = null;
  }, []);

  function finish(recording: Recording, transcript?: string, message = '') {
    if (active.current !== recording) return;
    active.current = null;
    dispose(recording);
    setPreview('');
    setPhase('idle');
    setError(message);
    if (transcript?.trim()) callback.current(transcript.trim(), true);
  }

  async function transcribeFile(recording: Recording, mimeType: string) {
    clearTimeout(recording.fallback);
    recording.waitingForFinal = false;
    try {
      const signal = AbortSignal.any([recording.abort.signal, AbortSignal.timeout(24_000)]);
      const result = await paymatesApi.transcribe(recording.chunks, mimeType, signal);
      finish(recording, result.transcript);
    } catch (cause) {
      if (active.current !== recording) return;
      const partial = recording.partial.trim();
      finish(recording, undefined, partial
        ? 'Chưa chép lời hoàn chỉnh. Bạn có thể dùng phần đã nghe bên dưới.'
        : cause instanceof Error ? cause.message : 'Không thể chép lời. Bạn có thể nhập bằng chữ.');
      if (partial) setPreview(partial);
    }
  }

  async function connect(recording: Recording, stream: MediaStream) {
    const signal = AbortSignal.any([recording.abort.signal, AbortSignal.timeout(6_000)]);
    const { clientSecret } = await paymatesApi.transcriptionSecret(signal);
    signal.throwIfAborted();
    const peer = new RTCPeerConnection();
    recording.peer = peer;
    for (const track of stream.getAudioTracks()) {
      track.enabled = false;
      peer.addTrack(track, stream);
    }
    const channel = peer.createDataChannel('oai-events');
    recording.channel = channel;
    channel.onmessage = ({ data }) => {
      if (active.current !== recording) return;
      let event: { type?: string; event_id?: string; delta?: string; transcript?: string };
      try { event = JSON.parse(data); } catch { return; }
      if (event.event_id && recording.events.has(event.event_id)) return;
      if (event.event_id) recording.events.add(event.event_id);
      if (event.type === 'conversation.item.input_audio_transcription.delta' && typeof event.delta === 'string') {
        recording.partial += event.delta;
        if (recording.frame === undefined) {
          recording.frame = requestAnimationFrame(() => {
            recording.frame = undefined;
            setPreview(recording.partial);
          });
        }
      }
      if (event.type === 'conversation.item.input_audio_transcription.completed' && recording.waitingForFinal && event.transcript?.trim()) {
        finish(recording, event.transcript);
      }
    };
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const result = await fetch('https://api.openai.com/v1/realtime/calls', {
      method: 'POST',
      headers: { Authorization: `Bearer ${clientSecret}`, 'Content-Type': 'application/sdp' },
      body: offer.sdp,
      signal,
    });
    if (!result.ok) throw new Error('Không thể mở phiên chép lời trực tiếp.');
    await peer.setRemoteDescription({ type: 'answer', sdp: await result.text() });
    signal.throwIfAborted();
    if (channel.readyState !== 'open') {
      await new Promise<void>((resolve, reject) => {
        const opened = () => {
          signal.removeEventListener('abort', aborted);
          resolve();
        };
        const aborted = () => {
          channel.removeEventListener('open', opened);
          reject(signal.reason);
        };
        channel.addEventListener('open', opened, { once: true });
        signal.addEventListener('abort', aborted, { once: true });
      });
    }
  }

  async function start() {
    if (active.current || disabled) return;
    onStart();
    setError('');
    setPreview('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Trình duyệt không hỗ trợ ghi âm. Bạn có thể nhập bằng chữ.');
      return;
    }
    const recording: Recording = {
      abort: new AbortController(), chunks: [], partial: '', events: new Set(), waitingForFinal: false,
    };
    active.current = recording;
    setPhase('connecting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (active.current !== recording) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recording.stream = stream;
      if (typeof RTCPeerConnection !== 'undefined') {
        try { await connect(recording, stream); }
        catch {
          recording.channel?.close();
          recording.peer?.close();
          recording.channel = undefined;
        }
      }
      if (active.current !== recording) return;
      stream.getAudioTracks().forEach((track) => { track.enabled = true; });
      const recorder = new MediaRecorder(stream);
      recording.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) recording.chunks.push(event.data);
      };
      recorder.onerror = () => finish(recording, undefined, 'Không thể tiếp tục ghi âm.');
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setPhase('transcribing');
        if (recording.channel?.readyState === 'open') {
          recording.waitingForFinal = true;
          try {
            recording.channel.send(JSON.stringify({ type: 'input_audio_buffer.commit' }));
            recording.fallback = setTimeout(() => void transcribeFile(recording, recorder.mimeType), 3000);
            return;
          } catch {
            // The recorded audio can still be sent to the HTTP endpoint.
          }
        }
        void transcribeFile(recording, recorder.mimeType);
      };
      recorder.start();
      recording.limit = setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 25_000);
      setPhase('recording');
    } catch {
      finish(recording, undefined, 'Không thể truy cập microphone. Bạn có thể nhập bằng chữ.');
    }
  }

  const label = {
    idle: 'Ghi âm', connecting: 'Đang mở mic', recording: 'Dừng ghi âm', transcribing: 'Đang chép lời',
  }[phase];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button"
        className={`min-h-10 rounded-lg px-3 text-sm font-semibold ${phase === 'recording' ? 'bg-red-700 text-white' : 'bg-[#e4f3ee] text-[#00463b]'} disabled:opacity-50`}
        aria-pressed={phase === 'recording'} disabled={disabled && phase === 'idle'}
        onClick={() => {
          const recording = active.current;
          if (phase === 'recording' && recording?.recorder?.state === 'recording') {
            setPhase('transcribing');
            recording.recorder.stop();
          } else if (recording) finish(recording);
          else void start();
        }}>
        {phase === 'connecting' || phase === 'transcribing' ? `${label} · Hủy` : label}
      </button>
      {phase === 'recording' && <span role="status" className="text-sm text-red-700">Đang nghe</span>}
      {error && <span role="status" className="text-sm text-red-700">{error}</span>}
      {preview && <p className="w-full break-words rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800">{preview}</p>}
      {preview && phase === 'idle' && <button type="button" className="text-sm font-semibold text-[#00463b]" onClick={() => {
        callback.current(preview, false);
        setPreview('');
      }}>Dùng phần đã nghe</button>}
    </div>
  );
}
