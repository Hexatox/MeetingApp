import { createContext, useContext, type ReactNode } from 'react';
import { useMedia, type MediaController } from '../hooks/useMedia';

const MediaContext = createContext<MediaController | null>(null);

export function MediaProvider({ children }: { children: ReactNode }) {
  const media = useMedia();
  return <MediaContext.Provider value={media}>{children}</MediaContext.Provider>;
}

export function useMediaContext(): MediaController {
  const ctx = useContext(MediaContext);
  if (!ctx) {
    throw new Error('useMediaContext must be used inside MediaProvider');
  }
  return ctx;
}
