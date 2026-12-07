import { useCallback, useEffect, useState } from 'react';

interface SpeakOptions {
  language?: string;
  rate?: number;
  pitch?: number;
}

interface SpeechSynthesisState {
  supported: boolean;
  speaking: boolean;
  speak: (text: string, options?: SpeakOptions) => void;
  cancel: () => void;
}

/**
 * Thin wrapper around `window.speechSynthesis`. Lets pages read turn-by-turn
 * steps aloud without bundling a TTS service.
 */
export function useSpeechSynthesis(): SpeechSynthesisState {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!supported) return;
    const handleEnd = () => setSpeaking(false);
    // No reliable global event for "started" on every browser, so we toggle
    // in `speak` and listen for `voiceschanged` only as a hint.
    window.speechSynthesis.addEventListener?.('voiceschanged', handleEnd as EventListener);
    return () => {
      window.speechSynthesis.removeEventListener?.(
        'voiceschanged',
        handleEnd as EventListener,
      );
    };
  }, [supported]);

  const speak = useCallback(
    (text: string, options?: SpeakOptions) => {
      if (!supported || !text.trim()) return;
      const utter = new SpeechSynthesisUtterance(text);
      if (options?.language) utter.lang = options.language;
      utter.rate = options?.rate ?? 1;
      utter.pitch = options?.pitch ?? 1;
      utter.onstart = () => setSpeaking(true);
      utter.onend = () => setSpeaking(false);
      utter.onerror = () => setSpeaking(false);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    },
    [supported],
  );

  const cancel = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [supported]);

  return { supported, speaking, speak, cancel };
}
