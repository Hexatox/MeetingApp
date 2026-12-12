import { useEffect, useState } from 'react';

/**
 * Computes a smoothed 0..1 microphone input level for the pre-join mic check.
 */
export function useMicLevel(stream: MediaStream | null, enabled: boolean): number {
  const [level, setLevel] = useState(0);
  const trackId = stream?.getAudioTracks()[0]?.id ?? 'none';

  useEffect(() => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    const audioTrack = stream?.getAudioTracks().find((t) => t.readyState === 'live');
    if (!AudioCtx || !enabled || !stream || !audioTrack) {
      setLevel(0);
      return;
    }

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }

    let source: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    try {
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
    } catch {
      void ctx.close();
      return;
    }

    const buffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    const resume = () => {
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume();
      }
    };
    window.addEventListener('pointerdown', resume, { once: true });

    const timer = window.setInterval(() => {
      if (!analyser || !ctx || ctx.state !== 'running') return;
      analyser.getByteTimeDomainData(buffer);
      let sumSq = 0;
      for (let i = 0; i < buffer.length; i += 1) {
        const centered = (buffer[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / buffer.length);
      const normalized = Math.min(1, rms * 5.5);
      setLevel(normalized < 0.04 ? 0 : normalized);
    }, 90);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', resume);
      try {
        source?.disconnect();
        analyser?.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      if (ctx) {
        void ctx.close();
      }
    };
  }, [enabled, stream, trackId]);

  return level;
}
