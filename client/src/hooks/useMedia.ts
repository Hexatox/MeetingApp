import { useCallback, useRef, useState } from 'react';

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30 },
};

function describeMediaError(err: unknown): string {
  if (!(err instanceof DOMException)) {
    return 'Could not access your camera or microphone. You can still join without them.';
  }
  switch (err.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera or microphone permission was denied. Click the lock/camera icon in your browser address bar to allow access, then retry — or join without them.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera or microphone was detected on this device. You can still join the meeting.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your camera or microphone is already in use by another application.';
    default:
      return `Media error (${err.name}): ${err.message || 'Could not start camera or mic.'}`;
  }
}

export interface MediaController {
  localStream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  hasAudioTrack: boolean;
  hasVideoTrack: boolean;
  mediaError: string | null;
  isInitializing: boolean;
  initMedia: () => Promise<void>;
  toggleAudio: () => Promise<{ enabled: boolean; track: MediaStreamTrack | null }>;
  toggleVideo: () => Promise<{ enabled: boolean; track: MediaStreamTrack | null }>;
  stopAllTracks: () => void;
}

export function useMedia(): MediaController {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const initializingRef = useRef(false);

  const updateStreamTracks = useCallback((tracks: MediaStreamTrack[]) => {
    const nextStream = tracks.length > 0 ? new MediaStream(tracks) : null;
    streamRef.current = nextStream;
    setLocalStream(nextStream);
  }, []);

  const stopAllTracks = useCallback(() => {
    const current = streamRef.current;
    if (current) {
      current.getTracks().forEach((track) => track.stop());
    }
    streamRef.current = null;
    setLocalStream(null);
    setAudioEnabled(false);
    setVideoEnabled(false);
  }, []);

  const initMedia = useCallback(async () => {
    if (initializingRef.current) return;
    if (streamRef.current && streamRef.current.getTracks().some((t) => t.readyState === 'live')) {
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError(
        'Camera and microphone require HTTPS (or localhost). You can still join without them.'
      );
      return;
    }

    initializingRef.current = true;
    setIsInitializing(true);
    setMediaError(null);

    try {
      const combined = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CONSTRAINTS,
        video: VIDEO_CONSTRAINTS,
      });
      const tracks = combined.getTracks();
      updateStreamTracks(tracks);
      setAudioEnabled(combined.getAudioTracks().some((t) => t.enabled));
      setVideoEnabled(combined.getVideoTracks().some((t) => t.enabled));
    } catch (combinedErr) {
      // Fallback: attempt audio-only and video-only independently
      const collected: MediaStreamTrack[] = [];
      let audioOk = false;
      let videoOk = false;

      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: false,
        });
        collected.push(...audioOnly.getAudioTracks());
        audioOk = audioOnly.getAudioTracks().length > 0;
      } catch {
        // Ignore; handled below
      }

      try {
        const videoOnly = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: VIDEO_CONSTRAINTS,
        });
        collected.push(...videoOnly.getVideoTracks());
        videoOk = videoOnly.getVideoTracks().length > 0;
      } catch {
        // Ignore; handled below
      }

      updateStreamTracks(collected);
      setAudioEnabled(audioOk);
      setVideoEnabled(videoOk);

      if (!audioOk || !videoOk) {
        setMediaError(describeMediaError(combinedErr));
      }
    } finally {
      initializingRef.current = false;
      setIsInitializing(false);
    }
  }, [updateStreamTracks]);

  const toggleAudio = useCallback(async (): Promise<{
    enabled: boolean;
    track: MediaStreamTrack | null;
  }> => {
    const current = streamRef.current;
    const existingAudio = current?.getAudioTracks().find((t) => t.readyState === 'live');

    if (existingAudio) {
      const next = !existingAudio.enabled;
      existingAudio.enabled = next;
      setAudioEnabled(next);
      return { enabled: next, track: existingAudio };
    }

    // User joined without mic or previously lost track; try acquiring now
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Microphone requires HTTPS or localhost.');
      return { enabled: false, track: null };
    }

    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CONSTRAINTS,
        video: false,
      });
      const newTrack = audioStream.getAudioTracks()[0] ?? null;
      if (!newTrack) return { enabled: false, track: null };
      const existingOthers = streamRef.current ? streamRef.current.getVideoTracks() : [];
      updateStreamTracks([...existingOthers, newTrack]);
      setAudioEnabled(true);
      setMediaError(null);
      return { enabled: true, track: newTrack };
    } catch (err) {
      setMediaError(describeMediaError(err));
      setAudioEnabled(false);
      return { enabled: false, track: null };
    }
  }, [updateStreamTracks]);

  const toggleVideo = useCallback(async (): Promise<{
    enabled: boolean;
    track: MediaStreamTrack | null;
  }> => {
    const current = streamRef.current;
    const existingVideo = current?.getVideoTracks().find((t) => t.readyState === 'live');

    if (existingVideo && videoEnabled) {
      // Stop hardware track so webcam LED turns off; usePeers replaces sender track with null
      existingVideo.stop();
      const remaining = current ? current.getAudioTracks() : [];
      updateStreamTracks(remaining);
      setVideoEnabled(false);
      return { enabled: false, track: null };
    }

    if (existingVideo && !videoEnabled) {
      existingVideo.enabled = true;
      setVideoEnabled(true);
      return { enabled: true, track: existingVideo };
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Camera requires HTTPS or localhost.');
      return { enabled: false, track: null };
    }

    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: VIDEO_CONSTRAINTS,
      });
      const newTrack = videoStream.getVideoTracks()[0] ?? null;
      if (!newTrack) {
        return { enabled: false, track: null };
      }
      const remaining = streamRef.current ? streamRef.current.getAudioTracks() : [];
      updateStreamTracks([...remaining, newTrack]);
      setVideoEnabled(true);
      setMediaError(null);
      return { enabled: true, track: newTrack };
    } catch (err) {
      setMediaError(describeMediaError(err));
      setVideoEnabled(false);
      return { enabled: false, track: null };
    }
  }, [updateStreamTracks, videoEnabled]);

  const hasAudioTrack = Boolean(localStream?.getAudioTracks().some((t) => t.readyState === 'live'));
  const hasVideoTrack = Boolean(localStream?.getVideoTracks().some((t) => t.readyState === 'live'));

  return {
    localStream,
    audioEnabled,
    videoEnabled,
    hasAudioTrack,
    hasVideoTrack,
    mediaError,
    isInitializing,
    initMedia,
    toggleAudio,
    toggleVideo,
    stopAllTracks,
  };
}
