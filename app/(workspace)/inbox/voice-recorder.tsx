'use client';

import { useEffect, useRef, useState } from 'react';
import Loader from '../../loader';

export const maxAttachmentBytes = 4_000_000;
const formats = [
  { mime: 'audio/ogg;codecs=opus', type: 'audio/ogg', extension: 'ogg', voice: true },
  { mime: 'audio/mp4;codecs=mp4a.40.2', type: 'audio/mp4', extension: 'm4a', voice: false },
  { mime: 'audio/mp4', type: 'audio/mp4', extension: 'm4a', voice: false }
];

type Capture = { stream: MediaStream; recorder?: MediaRecorder };
type Props = {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onFile: (file: File, voice: boolean) => void;
  onError: (message: string) => void;
};

export default function VoiceRecorder({ disabled, onBusy, onFile, onError }: Props) {
  const [phase, setPhase] = useState<'idle' | 'permission' | 'recording' | 'finishing'>('idle');
  const request = useRef<AbortController | null>(null);
  const capture = useRef<Capture | null>(null);

  useEffect(() => () => {
    request.current?.abort();
    const active = capture.current;
    capture.current = null;
    if (active?.recorder && active.recorder.state !== 'inactive') active.recorder.stop();
    active?.stream.getTracks().forEach(track => track.stop());
    onBusy(false);
  }, [onBusy]);

  function reset(active?: Capture) {
    capture.current = null;
    active?.stream.getTracks().forEach(track => track.stop());
    request.current = null;
    setPhase('idle');
    onBusy(false);
  }

  async function start() {
    if (disabled || request.current) return;
    onError('');
    const format = typeof MediaRecorder !== 'undefined' && formats.find(item => MediaRecorder.isTypeSupported(item.mime));
    if (!navigator.mediaDevices?.getUserMedia || !format) {
      onError('Voice recording is unavailable in this browser. You can still attach an audio file.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setPhase('permission');
    onBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (controller.signal.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const active: Capture = { stream };
      capture.current = active;
      const recorder = new MediaRecorder(stream, { mimeType: format.mime, audioBitsPerSecond: 64_000 });
      active.recorder = recorder;
      const chunks: Blob[] = [];
      let size = 0;
      recorder.ondataavailable = event => {
        if (capture.current !== active || !event.data.size) return;
        size += event.data.size;
        if (size <= maxAttachmentBytes) chunks.push(event.data);
        else if (recorder.state === 'recording') recorder.stop();
      };
      recorder.onerror = () => {
        if (capture.current !== active) return;
        reset(active);
        onError('Recording was interrupted. Try recording again.');
      };
      recorder.onstop = () => {
        if (capture.current !== active) return;
        reset(active);
        if (!size || size > maxAttachmentBytes) {
          onError(size ? 'Recording exceeded 4 MB. Record a shorter message.' : 'No audio was recorded. Try again.');
          return;
        }
        onFile(new File(chunks, 'voice-message.' + format.extension, { type: format.type }), format.voice);
      };
      recorder.start(1000);
      setPhase('recording');
    } catch (failure) {
      if (controller.signal.aborted) return;
      reset(capture.current ?? undefined);
      onError(failure instanceof DOMException && failure.name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow access in your browser and try again.'
        : 'Could not start the microphone. Check that it is connected and try again.');
    }
  }

  function cancel() {
    request.current?.abort();
    const active = capture.current;
    reset(active ?? undefined);
    if (active?.recorder && active.recorder.state !== 'inactive') active.recorder.stop();
  }

  if (phase === 'idle') return <button type="button" className="secondary record-button" disabled={disabled} onClick={() => void start()}>Record voice</button>;
  return <div className="record-actions">
    {phase === 'recording' ? <>
      <span className="record-status" role="status">Recording…</span>
      <button type="button" onClick={() => {
        if (capture.current?.recorder?.state !== 'recording') return;
        setPhase('finishing');
        capture.current.recorder.stop();
      }}>Stop recording</button>
    </> : <Loader label={phase === 'permission' ? 'Waiting for microphone…' : 'Preparing recording…'} variant="inline" />}
    <button type="button" className="secondary" onClick={cancel}>Cancel</button>
  </div>;
}
