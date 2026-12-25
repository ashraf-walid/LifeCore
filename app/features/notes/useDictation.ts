"use client";

// features/notes/useDictation.ts
// Browser built-in speech recognition (Web Speech API), Egyptian Arabic.
// Free, no key or server; needs internet and a supporting browser
// (Chrome on Android/desktop). Final phrases are handed to the caller to
// append; interim words are exposed for live feedback.

import { useCallback, useEffect, useRef, useState } from "react";

interface RecognitionResultItem {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResultItem>;
}
interface RecognitionErrorEvent {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function"
    ? (ctor as new () => SpeechRecognitionLike)
    : null;
}

export function useDictation(onFinalText: (text: string) => void) {
  const [supported] = useState(() => recognitionCtor() !== null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wantListeningRef = useRef(false);
  const callbackRef = useRef(onFinalText);
  useEffect(() => {
    callbackRef.current = onFinalText;
  }, [onFinalText]);

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    setListening(false);
    setInterim("");
    try {
      recognitionRef.current?.stop();
    } catch {
      // already stopped
    }
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    setError(null);
    const recognition = new Ctor();
    recognition.lang = "ar-EG";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let interimText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0].transcript.trim();
        if (!transcript) continue;
        if (result.isFinal) callbackRef.current(transcript);
        else interimText += transcript;
      }
      setInterim(interimText);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        wantListeningRef.current = false;
        setListening(false);
        setError("المايك مقفول — اسمح للتطبيق باستخدام الميكروفون من إعدادات المتصفح");
      } else if (event.error === "network") {
        setError("الإملاء الصوتي محتاج إنترنت");
      }
      // "no-speech" / "aborted": onend handles restart or shutdown.
    };
    recognition.onend = () => {
      setInterim("");
      // Chrome ends recognition after a silence; restart while the user
      // still wants to dictate.
      if (wantListeningRef.current) {
        try {
          recognition.start();
          return;
        } catch {
          // fall through to stopped state
        }
      }
      setListening(false);
    };
    recognitionRef.current = recognition;
    wantListeningRef.current = true;
    try {
      recognition.start();
      setListening(true);
    } catch {
      wantListeningRef.current = false;
      setError("تعذر تشغيل المايك، جرّب تاني");
    }
  }, []);

  const toggle = useCallback(() => {
    if (listening) stop();
    else start();
  }, [listening, start, stop]);

  // Stop dictation when the form unmounts.
  useEffect(() => {
    return () => {
      wantListeningRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // already stopped
      }
    };
  }, []);

  return { supported, listening, interim, error, toggle, stop };
}
