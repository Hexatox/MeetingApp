import { useEffect, useRef, useState } from 'react';
import { SelfieSegmentation, type Results } from '@mediapipe/selfie_segmentation';

export type BackgroundMode = 'original' | 'blur' | 'office' | 'conference' | 'virtual' | 'custom';

interface BackgroundProcessorOptions {
  stream: MediaStream | null;
  enabled: boolean;
  mode: BackgroundMode;
  customBackground: string | null;
}

export interface BackgroundProcessorState {
  processedStream: MediaStream | null;
  processedTrack: MediaStreamTrack | null;
  isProcessing: boolean;
  isSupported: boolean;
  error: string | null;
}

const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/';

/** Runs segmentation locally and exposes a canvas capture track for WebRTC. */
export function useBackgroundProcessor({
  stream,
  enabled,
  mode,
  customBackground,
}: BackgroundProcessorOptions): BackgroundProcessorState {
  const [state, setState] = useState<BackgroundProcessorState>({
    processedStream: null,
    processedTrack: null,
    isProcessing: false,
    isSupported: typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype,
    error: null,
  });
  const runIdRef = useRef(0);

  useEffect(() => {
    const videoTrack = stream?.getVideoTracks()[0];
    if (!enabled || mode === 'original' || !videoTrack || !state.isSupported) {
      setState((current) => ({ ...current, processedStream: null, processedTrack: null, isProcessing: false, error: null }));
      return;
    }

    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    // Keep alpha enabled so destination-in can apply the segmentation mask.
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) return;
    const output = canvas.captureStream(30);
    stream.getAudioTracks().forEach((track) => output.addTrack(track));
    let animationFrame = 0;
    let disposed = false;
    let lastInference = 0;
    let inferenceInFlight = false;
    let segmentation: SelfieSegmentation | null = null;
    let backgroundImage: HTMLImageElement | null = null;

    const drawBackground = () => {
      if (mode === 'blur') {
        context.filter = 'blur(18px)';
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        context.filter = 'none';
      } else if (backgroundImage?.complete) {
        context.drawImage(backgroundImage, 0, 0, canvas.width, canvas.height);
      } else {
        const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
        gradient.addColorStop(0, mode === 'office' ? '#243447' : '#17212b');
        gradient.addColorStop(1, mode === 'conference' || mode === 'virtual' ? '#8d6b4f' : '#2b3c4d');
        context.fillStyle = gradient;
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
    };

    const onResults = (results: Results) => {
      if (disposed || runIdRef.current !== runId) return;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(results.image, 0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = 'destination-in';
      context.drawImage(results.segmentationMask, 0, 0, canvas.width, canvas.height);
      context.globalCompositeOperation = 'destination-over';
      drawBackground();
      context.globalCompositeOperation = 'source-over';
    };

    const frame = (time: number) => {
      if (disposed) return;
      if (video.readyState >= 2 && time - lastInference >= 50 && segmentation && !inferenceInFlight) {
        lastInference = time;
        inferenceInFlight = true;
        void segmentation.send({ image: video }).catch(() => {}).finally(() => {
          inferenceInFlight = false;
        });
      }
      animationFrame = requestAnimationFrame(frame);
    };

    const start = async () => {
      try {
        video.srcObject = new MediaStream([videoTrack]);
        video.muted = true;
        await video.play();
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        if (customBackground) {
          backgroundImage = new Image();
          backgroundImage.src = customBackground;
        }
        segmentation = new SelfieSegmentation({ locateFile: (file) => `${MODEL_URL}${file}` });
        segmentation.setOptions({ modelSelection: 1 });
        segmentation.onResults(onResults);
        await segmentation.initialize();
        if (disposed) return;
        setState((current) => ({ ...current, processedStream: output, processedTrack: output.getVideoTracks()[0] ?? null, isProcessing: true, error: null }));
        animationFrame = requestAnimationFrame(frame);
      } catch (error) {
        if (!disposed) setState((current) => ({ ...current, processedStream: null, processedTrack: null, isProcessing: false, error: error instanceof Error ? error.message : 'Background processing is unavailable.' }));
      }
    };
    void start();

    return () => {
      disposed = true;
      cancelAnimationFrame(animationFrame);
      video.pause();
      video.srcObject = null;
      output.getTracks().forEach((track) => track.stop());
      if (segmentation) void segmentation.close();
    };
  }, [customBackground, enabled, mode, state.isSupported, stream]);

  return state;
}
