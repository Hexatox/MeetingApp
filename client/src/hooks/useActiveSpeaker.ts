import { useEffect, useState } from 'react';

interface SpeakerTarget {
  id: string;
  stream: MediaStream | null;
  audioEnabled: boolean;
}

/**
 * Monitors unmuted audio streams via Web Audio API and returns the set of
 * participant IDs currently speaking.
 */
export function useActiveSpeaker(targets: SpeakerTarget[]): Set<string> {
  const [speakingIds, setSpeakingIds] = useState<Set<string>>(new Set());

  const signature = targets
    .map((t) => {
      const trackId = t.stream?.getAudioTracks()[0]?.id ?? 'none';
      return `${t.id}:${t.audioEnabled}:${trackId}`;
    })
    .join('|');

  useEffect(() => {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const activeTargets = targets.filter(
      (t) => t.audioEnabled && t.stream && t.stream.getAudioTracks().some((tr) => tr.readyState === 'live')
    );

    if (activeTargets.length === 0) {
      setSpeakingIds(new Set());
      return;
    }

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }

    const analysers: Array<{
      id: string;
      analyser: AnalyserNode;
      source: MediaStreamAudioSourceNode;
      buffer: Uint8Array<ArrayBuffer>;
    }> = [];

    for (const target of activeTargets) {
      if (!target.stream) continue;
      try {
        const source = ctx.createMediaStreamSource(target.stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const buffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        analysers.push({ id: target.id, analyser, source, buffer });
      } catch {
        // Stream may lack playable audio tracks
      }
    }

    if (analysers.length === 0) {
      void ctx.close();
      return;
    }

    const resumeAudio = () => {
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume();
      }
    };
    window.addEventListener('pointerdown', resumeAudio, { once: true });

    const interval = window.setInterval(() => {
      if (!ctx || ctx.state !== 'running') return;
      const next = new Set<string>();
      for (const item of analysers) {
        item.analyser.getByteTimeDomainData(item.buffer);
        let sumSq = 0;
        for (let i = 0; i < item.buffer.length; i += 1) {
          const centered = (item.buffer[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / item.buffer.length);
        if (rms > 0.03) {
          next.add(item.id);
        }
      }
      setSpeakingIds((prev) => {
        if (prev.size === next.size && [...prev].every((id) => next.has(id))) {
          return prev;
        }
        return next;
      });
    }, 150);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pointerdown', resumeAudio);
      analysers.forEach(({ source, analyser }) => {
        try {
          source.disconnect();
          analyser.disconnect();
        } catch {
          // Ignore cleanup errors
        }
      });
      if (ctx) {
        void ctx.close();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return speakingIds;
}
