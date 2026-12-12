import { useCallback, useEffect, useRef, useState } from 'react';

interface UseScreenShareOptions {
  presenterId: string | null;
  selfId: string | null;
  startShareSignal: (stream: MediaStream) => Promise<{ ok: boolean; error?: string }>;
  stopShareSignal: () => Promise<void>;
  onNotice: (message: string) => void;
}

export function useScreenShare({
  presenterId,
  selfId,
  startShareSignal,
  stopShareSignal,
  onNotice,
}: UseScreenShareOptions) {
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const isSupported = Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );

  const isSharing = Boolean(localScreenStream);

  const stopScreenShare = useCallback(async () => {
    const active = screenStreamRef.current;
    if (!active) return;
    screenStreamRef.current = null;
    setLocalScreenStream(null);
    active.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    await stopShareSignal();
  }, [stopShareSignal]);

  const startScreenShare = useCallback(async () => {
    if (!isSupported) {
      onNotice('Screen sharing is not supported on this browser.');
      return;
    }

    if (screenStreamRef.current) {
      await stopScreenShare();
      return;
    }

    if (presenterId && presenterId !== selfId) {
      onNotice('Someone else is already sharing their screen. Wait until they stop.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: false,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        // User cancelled the browser picker
        return;
      }
      onNotice('Could not start screen sharing.');
      return;
    }

    const ack = await startShareSignal(stream);
    if (!ack.ok) {
      stream.getTracks().forEach((t) => t.stop());
      onNotice(ack.error || 'Someone else is already sharing their screen.');
      return;
    }

    screenStreamRef.current = stream;
    setLocalScreenStream(stream);

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => {
        void stopScreenShare();
      };
    }
  }, [isSupported, onNotice, presenterId, selfId, startShareSignal, stopScreenShare]);

  useEffect(() => {
    return () => {
      const active = screenStreamRef.current;
      if (active) {
        active.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        screenStreamRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    isSharing,
    localScreenStream,
    startScreenShare,
    stopScreenShare,
  };
}
