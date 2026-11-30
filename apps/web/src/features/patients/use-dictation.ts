'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

interface Recogniser {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
type RecogniserClass = new () => Recogniser;

const recogniserClass = (): RecogniserClass | null => {
  const w = globalThis as {
    SpeechRecognition?: RecogniserClass;
    webkitSpeechRecognition?: RecogniserClass;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/** Browser dictation. `supported` is false where there is none, and the button is not shown. */
export function useDictation(onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recogniser = useRef<Recogniser | null>(null);
  const callback = useRef(onText);
  callback.current = onText;

  useEffect(() => {
    setSupported(recogniserClass() !== null);
    return () => recogniser.current?.stop();
  }, []);

  const toggle = useCallback(() => {
    if (recogniser.current) {
      recogniser.current.stop();
      return;
    }
    const Class = recogniserClass();
    if (!Class) return;
    const r = new Class();
    r.lang = 'en-AU';
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const result = e.results[i];
        if (result?.isFinal) callback.current(result[0].transcript.trim());
      }
    };
    r.onend = () => {
      recogniser.current = null;
      setListening(false);
    };
    r.onerror = r.onend;
    recogniser.current = r;
    r.start();
    setListening(true);
  }, []);

  return { supported, listening, toggle };
}
