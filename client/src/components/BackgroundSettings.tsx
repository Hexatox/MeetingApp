import { ImagePlus, Sparkles, Upload, X } from 'lucide-react';
import { useEffect, useRef, type ChangeEvent } from 'react';
import type { BackgroundMode } from '../hooks/useBackgroundProcessor';

interface BackgroundSettingsProps {
  enabled: boolean;
  mode: BackgroundMode;
  customBackground: string | null;
  previewStream: MediaStream | null;
  onEnabledChange: (enabled: boolean) => void;
  onModeChange: (mode: BackgroundMode) => void;
  onCustomBackground: (background: string) => void;
  onClose: () => void;
}

const options: Array<{ mode: BackgroundMode; label: string; description: string }> = [
  { mode: 'original', label: 'Original', description: 'Keep your camera background' },
  { mode: 'blur', label: 'Soft blur', description: 'Subtle depth-of-field blur' },
  { mode: 'office', label: 'Professional office', description: 'Warm, polished office backdrop' },
  { mode: 'conference', label: 'Modern conference room', description: 'Glass, wood and daylight' },
  { mode: 'virtual', label: 'Virtual conference environment', description: 'Shared room background' },
];

export function BackgroundSettings({ enabled, mode, customBackground, previewStream, onEnabledChange, onModeChange, onCustomBackground, onClose }: BackgroundSettingsProps) {
  const previewRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (previewRef.current) previewRef.current.srcObject = previewStream;
  }, [previewStream]);
  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === 'string') { onCustomBackground(reader.result); onEnabledChange(true); onModeChange('custom'); } };
    reader.readAsDataURL(file);
  };

  return (
    <aside className="background-settings" aria-label="Background settings">
      <div className="settings-header"><div><span className="eyebrow"><Sparkles size={13} /> AI camera</span><h2>Background</h2></div><button type="button" className="panel-close-btn" onClick={onClose} aria-label="Close background settings"><X size={18} /></button></div>
      <div className="background-preview"><video ref={previewRef} autoPlay muted playsInline /><span>{enabled && mode !== 'original' ? 'Live processed preview' : 'Original camera preview'}</span></div>
      <label className="settings-toggle"><span><strong>Remove my background</strong><small>Runs locally on your device</small></span><input type="checkbox" checked={enabled} onChange={(event) => onEnabledChange(event.target.checked)} /></label>
      <div className="background-options">
        {options.map((option) => <button key={option.mode} type="button" className={`background-option ${enabled && mode === option.mode ? 'selected' : ''}`} onClick={() => { onEnabledChange(option.mode !== 'original'); onModeChange(option.mode); }}><span className={`background-swatch swatch-${option.mode}`}><ImagePlus size={16} /></span><span><strong>{option.label}</strong><small>{option.description}</small></span></button>)}
        <label className={`background-option ${mode === 'custom' ? 'selected' : ''}`}><span className="background-swatch swatch-custom">{customBackground ? <img src={customBackground} alt="" /> : <Upload size={16} />}</span><span><strong>Custom upload</strong><small>Use your own meeting background</small></span><input type="file" accept="image/*" onChange={handleUpload} /></label>
      </div>
      {!enabled && <p className="settings-note">AI processing is disabled. Your original camera track is being shared.</p>}
    </aside>
  );
}
