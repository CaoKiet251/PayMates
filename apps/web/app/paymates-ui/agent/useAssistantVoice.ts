'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { paymatesApi } from '../api';
import { formatVndForSpeech } from './speechMoney';

type VoiceStatus = 'connecting' | 'listening' | 'speaking' | 'error';
type VoiceEvents = {
  onStart: () => void;
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
};

export function useAssistantVoice(enabled: boolean, events: VoiceEvents, attempt: number) {
  const [status, setStatus] = useState<VoiceStatus>('connecting');
  const [error, setError] = useState('');
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const channel = useRef<RTCDataChannel | undefined>(undefined);
  const audio = useRef<HTMLAudioElement | undefined>(undefined);
  const ready = useRef(false);
  const queued = useRef('');
  const speaking = useRef(false);

  const send = useCallback((event: Record<string, unknown>) => {
    if (channel.current?.readyState === 'open') channel.current.send(JSON.stringify(event));
  }, []);

  const interrupt = useCallback(() => {
    queued.current = '';
    if (!speaking.current) return;
    speaking.current = false;
    send({ type: 'response.cancel' });
    send({ type: 'output_audio_buffer.clear' });
    setStatus('listening');
  }, [send]);

  const speak = useCallback((text: string) => {
    if (!text) return;
    if (!ready.current) { queued.current = text; return; }
    interrupt();
    speaking.current = true;
    setStatus('speaking');
    send({ type: 'response.create', response: {
      output_modalities: ['audio'], conversation: 'none', input: [], tool_choice: 'none',
      instructions: `Đọc nguyên văn chuỗi sau bằng tiếng Việt với nhịp tự nhiên. Giữ nguyên số tiền đã viết bằng chữ và đơn vị đồng. Bỏ dấu ngoặc kép bao quanh và ngừng sau câu cuối. ${JSON.stringify(formatVndForSpeech(text))}`,
    } });
  }, [interrupt, send]);

  const resume = useCallback(() => {
    void audio.current?.play().then(() => setError('')).catch(() => setError('Bấm Bật tiếng để nghe trợ lý.'));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const connection = new AbortController();
    let peer: RTCPeerConnection | undefined;
    let stream: MediaStream | undefined;
    let currentItem: string | undefined;
    let transcript = '';
    const close = () => {
      connection.abort();
      ready.current = false;
      speaking.current = false;
      queued.current = '';
      channel.current?.close();
      channel.current = undefined;
      peer?.close();
      stream?.getTracks().forEach((track) => track.stop());
      if (audio.current) { audio.current.pause(); audio.current.srcObject = null; audio.current = undefined; }
    };

    setStatus('connecting');
    setError('');
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        throw new Error('Trình duyệt chưa hỗ trợ mic. Bạn có thể nhập bằng chữ.');
      }
      const signal = AbortSignal.any([connection.signal, AbortSignal.timeout(15_000)]);
      const { clientSecret, model } = await paymatesApi.realtimeClientSecret(signal);
      signal.throwIfAborted();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (connection.signal.aborted) { stream.getTracks().forEach((track) => track.stop()); return; }
      peer = new RTCPeerConnection();
      const dc = peer.createDataChannel('oai-events');
      channel.current = dc;
      peer.ontrack = ({ streams }) => {
        if (connection.signal.aborted) return;
        audio.current ??= new Audio();
        audio.current.setAttribute('playsinline', '');
        audio.current.srcObject = streams[0];
        resume();
      };
      peer.onconnectionstatechange = () => {
        if (!connection.signal.aborted && peer?.connectionState === 'failed') {
          setError('Mic mất kết nối. Bạn có thể tiếp tục bằng chữ.');
          setStatus('error');
          close();
        }
      };
      stream.getTracks().forEach((track) => peer!.addTrack(track, stream!));
      dc.onopen = () => send({ type: 'session.update', session: {
        type: 'realtime', output_modalities: ['audio'], tools: [],
        audio: { input: {
          transcription: { model: 'gpt-transcribe', language: 'vi' },
          turn_detection: { type: 'server_vad', silence_duration_ms: 650, create_response: false, interrupt_response: false },
        } },
      } });
      dc.onmessage = ({ data: raw }) => {
        if (connection.signal.aborted) return;
        const data = JSON.parse(raw);
        switch (data.type) {
          case 'session.updated': {
            ready.current = true;
            setStatus('listening');
            const greeting = queued.current;
            queued.current = '';
            if (greeting) speak(greeting);
            break;
          }
          case 'input_audio_buffer.speech_started':
            currentItem = data.item_id;
            transcript = '';
            interrupt();
            eventsRef.current.onStart();
            break;
          case 'conversation.item.input_audio_transcription.delta':
            if (currentItem !== data.item_id) break;
            transcript += data.delta;
            eventsRef.current.onPartial(transcript);
            break;
          case 'conversation.item.input_audio_transcription.completed':
            if (currentItem !== data.item_id || !data.transcript?.trim()) break;
            currentItem = undefined;
            eventsRef.current.onFinal(data.transcript.trim());
            break;
          case 'conversation.item.input_audio_transcription.failed':
            setError('Chưa nghe rõ. Bạn có thể nói lại hoặc nhập chữ.');
            break;
          case 'output_audio_buffer.stopped':
          case 'output_audio_buffer.cleared':
            if (!speaking.current) break;
            speaking.current = false;
            setStatus('listening');
            break;
          case 'response.done':
            if (data.response?.status === 'failed') {
              speaking.current = false;
              setStatus('listening');
            }
            break;
          case 'error':
            if (!ready.current) {
              setError('Không thể mở phiên voice. Bạn có thể tiếp tục bằng chữ.');
              setStatus('error');
              close();
            }
            break;
        }
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const answer = await fetch(`https://api.openai.com/v1/realtime/calls?model=${encodeURIComponent(model)}`, {
        method: 'POST', headers: { Authorization: `Bearer ${clientSecret}`, 'Content-Type': 'application/sdp' },
        body: offer.sdp, signal,
      });
      if (!answer.ok) throw new Error('Không thể kết nối voice AI. Bạn có thể nhập bằng chữ.');
      await peer.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
    })().catch((cause: unknown) => {
      if (connection.signal.aborted) return;
      close();
      setError(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Bạn chưa cấp quyền mic. Bạn có thể tiếp tục bằng chữ.'
        : 'Voice chưa sẵn sàng. Bạn có thể tiếp tục bằng chữ.');
      setStatus('error');
    });
    return close;
  }, [enabled, interrupt, resume, send, speak, attempt]);

  return { status, error, interrupt, speak, resume };
}
