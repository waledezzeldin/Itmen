import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MessageSquareText,
  Mic,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  CountryCode,
  DoctorNote,
  DoctorNoteCategory,
  DoctorRole,
  Locale,
} from '../shared/types';
import {
  DOCTOR_NOTE_CATEGORIES,
  getDoctorRoleLabel,
} from '../shared/careTeam';
import { createDoctorNote, deleteDoctorNote } from '../lib/repository';
import { enhanceDoctorNote, transcribeDoctorNoteAudio } from '../lib/agentClient';
import { Button, Card } from './ui';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function speechLangFor(lang: 'ar' | 'en', country?: CountryCode): string {
  if (lang === 'en') return 'en-US';
  if (country === 'SA') return 'ar-SA';
  if (country === 'AE') return 'ar-AE';
  return 'ar-EG';
}

function joinSegments(base: string, addition: string): string {
  const b = base.trimEnd();
  const a = addition.trim();
  if (!b) return a.slice(0, 2000);
  if (!a) return b.slice(0, 2000);
  const sep = /[\s\n]$/.test(base) ? '' : ' ';
  return `${b}${sep}${a}`.slice(0, 2000);
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatNoteTime(ts: unknown, locale: Locale): string {
  if (!ts) return '';
  try {
    const ms =
      typeof ts === 'object' && ts !== null && 'toMillis' in ts
        ? (ts as { toMillis: () => number }).toMillis()
        : typeof ts === 'string'
        ? Date.parse(ts)
        : 0;
    if (!ms || Number.isNaN(ms)) return '';
    return new Date(ms).toLocaleString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio recording'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

export function DoctorTeamNotesPanel({
  locale,
  subjectUid,
  doctorUid,
  doctorName,
  doctorRole,
  doctorCountry,
  notes,
  onChanged,
}: {
  locale: Locale;
  subjectUid: string;
  doctorUid: string;
  doctorName: string;
  doctorRole: DoctorRole;
  doctorCountry?: CountryCode;
  notes: DoctorNote[];
  onChanged: () => Promise<void>;
}) {
  const ar = locale === 'ar';
  const [category, setCategory] = useState<DoctorNoteCategory>('general');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Voice dictation & AI enhancement state
  const [voiceLang, setVoiceLang] = useState<'ar' | 'en'>(locale === 'en' ? 'en' : 'ar');
  const [voiceMode, setVoiceMode] = useState<'idle' | 'live' | 'fallback_record'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [interimText, setInterimText] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');
  const [enhancedState, setEnhancedState] = useState<{
    original: string;
    changed: boolean;
    showOriginal: boolean;
  } | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const keepListeningRef = useRef(false);
  const sessionBaseRef = useRef('');
  const sessionFinalRef = useRef('');
  const interimRef = useRef('');
  const timerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);
  const voiceLangRef = useRef(voiceLang);
  const subjectUidRef = useRef(subjectUid);

  useEffect(() => {
    voiceLangRef.current = voiceLang;
  }, [voiceLang]);

  useEffect(() => {
    subjectUidRef.current = subjectUid;
  }, [subjectUid]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const cleanupRecording = useCallback(() => {
    keepListeningRef.current = false;
    clearTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.abort();
      } catch {
        // ignore abort errors
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    stopMediaTracks();
  }, [clearTimer, stopMediaTracks]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanupRecording();
    };
  }, [cleanupRecording]);

  const runEnhancement = useCallback(
    async (rawText: string) => {
      const cleaned = rawText.trim();
      if (cleaned.length < 3) return;
      setEnhancing(true);
      setErrorMsg('');
      setVoiceNotice('');
      try {
        const res = await enhanceDoctorNote({
          subjectUid: subjectUidRef.current,
          text: cleaned,
          language: voiceLangRef.current,
        });
        if (!mountedRef.current) return;
        setEnhancedState({
          original: cleaned,
          changed: res.changed,
          showOriginal: false,
        });
        setText(res.enhancedText);
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : '';
        setErrorMsg(
          msg.includes('AI_PAID_TIER') || msg.includes('disabled')
            ? ar
              ? 'تعذر تحسين الصياغة لأن ميزة الذكاء الاصطناعي قيد التفعيل (AI_PAID_TIER=true).'
              : 'AI enhancement is disabled on the server (set AI_PAID_TIER=true).'
            : msg
              ? ar
                ? `تعذر تحسين الصياغة: ${msg}`
                : `Could not enhance note: ${msg}`
              : ar
                ? 'تعذر تحسين الصياغة الآن. يمكنك المحاولة مرة أخرى.'
                : 'Could not enhance grammar right now. Please retry.'
        );
      } finally {
        if (mountedRef.current) setEnhancing(false);
      }
    },
    [ar]
  );

  const startTimer = useCallback(() => {
    clearTimer();
    setElapsedSec(0);
    timerRef.current = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  }, [clearTimer]);

  const startFallbackRecording = useCallback(async (notice?: string) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg(
        ar
          ? 'هذا المتصفح لا يدعم التسجيل الصوتي. جرّب Chrome أو Edge أو Safari الحديث.'
          : 'Voice recording is not supported in this browser. Try Chrome, Edge, or Safari.'
      );
      setVoiceMode('idle');
      return;
    }

    setErrorMsg('');
    if (notice) setVoiceNotice(notice);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const chosenMime = pickSupportedAudioMime();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        clearTimer();
        stopMediaTracks();
        mediaRecorderRef.current = null;
        if (!mountedRef.current) return;
        setVoiceMode('idle');

        const blobMime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: blobMime });
        audioChunksRef.current = [];
        if (blob.size < 400) return;

        setTranscribing(true);
        setVoiceNotice('');
        setErrorMsg('');
        try {
          const base64 = await blobToBase64(blob);
          const result = await transcribeDoctorNoteAudio({
            subjectUid: subjectUidRef.current,
            audioBase64: base64,
            mimeType: blobMime.split(';')[0] || 'audio/webm',
            language: voiceLangRef.current,
          });
          if (!mountedRef.current) return;
          const merged = joinSegments(sessionBaseRef.current, result.text);
          setText(merged);
          setEnhancedState(null);
        } catch (err) {
          if (!mountedRef.current) return;
          const msg = err instanceof Error ? err.message : '';
          setErrorMsg(
            msg
              ? ar
                ? `تعذر تحويل التسجيل الصوتي: ${msg}`
                : `Could not transcribe recording: ${msg}`
              : ar
                ? 'تعذر تحويل التسجيل الصوتي إلى نص. حاول مرة أخرى أو اكتب الملاحظة يدويًا.'
                : 'Could not transcribe the recording. Please try again or type the note.'
          );
        } finally {
          if (mountedRef.current) setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setVoiceMode('fallback_record');
      startTimer();
    } catch (err) {
      stopMediaTracks();
      setVoiceMode('idle');
      const errName = (err as { name?: string } | null)?.name || '';
      setErrorMsg(
        errName === 'NotAllowedError' || errName === 'PermissionDeniedError'
          ? ar
            ? 'يرجى السماح بصلاحية الميكروفون من إعدادات المتصفح لبدء الإملاء الصوتي.'
            : 'Please allow microphone access in your browser to use voice dictation.'
          : ar
            ? 'تعذر الوصول إلى الميكروفون الآن.'
            : 'Could not access the microphone right now.'
      );
    }
  }, [ar, clearTimer, runEnhancement, startTimer, stopMediaTracks]);

  const startLiveDictation = useCallback(async () => {
    if (voiceMode !== 'idle' || transcribing || enhancing) return;
    setErrorMsg('');
    setVoiceNotice('');
    setEnhancedState(null);
    sessionBaseRef.current = text;
    sessionFinalRef.current = '';
    interimRef.current = '';
    setInterimText('');

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      await startFallbackRecording(
        ar
          ? 'التحويل الفوري غير متاح بهذا المتصفح — جاري التسجيل للتحويل بالذكاء الاصطناعي.'
          : 'Live speech recognition is unavailable here — recording for AI transcription.'
      );
      return;
    }

    const startInstance = () => {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = speechLangFor(voiceLangRef.current, doctorCountry);

      rec.onresult = (ev) => {
        let finalizedChunk = '';
        let interimChunk = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const res = ev.results[i];
          const transcript = res[0]?.transcript ?? '';
          if (res.isFinal) {
            finalizedChunk += `${transcript} `;
          } else {
            interimChunk += transcript;
          }
        }
        if (finalizedChunk.trim()) {
          sessionFinalRef.current = joinSegments(sessionFinalRef.current, finalizedChunk);
          const next = joinSegments(sessionBaseRef.current, sessionFinalRef.current);
          setText(next);
        }
        interimRef.current = interimChunk.trim();
        setInterimText(interimRef.current);
      };

      rec.onerror = (ev) => {
        const code = ev.error;
        if (code === 'not-allowed' || code === 'audio-capture') {
          keepListeningRef.current = false;
          clearTimer();
          setVoiceMode('idle');
          setInterimText('');
          setErrorMsg(
            ar
              ? 'يرجى السماح بصلاحية الميكروفون من إعدادات المتصفح لبدء الإملاء الصوتي.'
              : 'Please allow microphone access in your browser to use voice dictation.'
          );
          return;
        }
        if (code === 'service-not-allowed' || code === 'network') {
          keepListeningRef.current = false;
          clearTimer();
          try {
            rec.onend = null;
            rec.abort();
          } catch {
            // ignore
          }
          recognitionRef.current = null;
          setInterimText('');
          void startFallbackRecording(
            ar
              ? 'تعذر الاتصال بالإملاء الفوري — تم التحويل للتسجيل الذكي تلقائيًا.'
              : 'Live dictation unreachable — switched to AI audio recording.'
          );
          return;
        }
        if (code === 'no-speech' || code === 'aborted') {
          // Benign pauses during dictation — keep session alive until user stops
          return;
        }
        setVoiceNotice(
          ar
            ? 'تحقق من الميكروفون واستمر في التحدث.'
            : 'Check your microphone and continue speaking.'
        );
      };

      rec.onend = () => {
        // Chrome ends continuous sessions after pauses; restart seamlessly while user is still dictating
        if (keepListeningRef.current && mountedRef.current) {
          sessionBaseRef.current = joinSegments(sessionBaseRef.current, sessionFinalRef.current);
          sessionFinalRef.current = '';
          try {
            startInstance();
          } catch {
            keepListeningRef.current = false;
            clearTimer();
            setVoiceMode('idle');
          }
        }
      };

      recognitionRef.current = rec;
      rec.start();
    };

    try {
      keepListeningRef.current = true;
      startInstance();
      setVoiceMode('live');
      startTimer();
    } catch {
      keepListeningRef.current = false;
      await startFallbackRecording(
        ar
          ? 'تم التحويل للتسجيل الذكي تلقائيًا.'
          : 'Switched to AI audio recording.'
      );
    }
  }, [
    ar,
    clearTimer,
    doctorCountry,
    enhancing,
    startFallbackRecording,
    startTimer,
    text,
    transcribing,
    voiceMode,
  ]);

  const stopDictation = useCallback(async () => {
    if (voiceMode === 'fallback_record') {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (voiceMode === 'live') {
      keepListeningRef.current = false;
      clearTimer();
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.onend = null;
          rec.stop();
        } catch {
          // ignore
        }
      }

      const trailingInterim = interimRef.current;
      interimRef.current = '';
      setInterimText('');
      setVoiceMode('idle');

      const withFinal = joinSegments(sessionBaseRef.current, sessionFinalRef.current);
      const completeText = trailingInterim ? joinSegments(withFinal, trailingInterim) : withFinal;
      sessionFinalRef.current = '';
      setText(completeText);
    }
  }, [clearTimer, voiceMode]);

  const handleManualEnhance = async () => {
    if (voiceMode !== 'idle' || transcribing || enhancing || text.trim().length < 3) return;
    await runEnhancement(text);
  };

  const handleRestoreOriginal = () => {
    if (!enhancedState) return;
    setText(enhancedState.original);
    setEnhancedState(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (voiceMode !== 'idle') {
      await stopDictation();
      return;
    }
    if (!text.trim()) return;
    setSaving(true);
    setErrorMsg('');
    try {
      await createDoctorNote({
        subjectUid,
        authorUid: doctorUid,
        authorName: doctorName,
        authorRole: doctorRole,
        category,
        text,
      });
      setText('');
      setEnhancedState(null);
      setVoiceNotice('');
      await onChanged();
    } catch {
      setErrorMsg(
        ar
          ? 'تعذر حفظ الملاحظة، حاول مرة أخرى.'
          : 'Could not save the note. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (noteId: string) => {
    setDeletingId(noteId);
    try {
      await deleteDoctorNote(subjectUid, noteId);
      await onChanged();
    } finally {
      setDeletingId(null);
    }
  };

  const getCategoryLabel = (id: DoctorNoteCategory) => {
    const found = DOCTOR_NOTE_CATEGORIES.find((c) => c.id === id);
    if (!found) return id;
    return ar ? found.ar : found.en;
  };

  const isListening = voiceMode !== 'idle';

  return (
    <div className="space-y-5">
      <Card className="space-y-3 border-[var(--primary)]/30">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <h2 className="text-base font-bold flex items-center gap-2">
              <MessageSquareText className="w-5 h-5 text-[var(--primary)]" strokeWidth={1.75} />
              <span>
                {ar ? 'ملاحظات فريق الأطباء' : 'Care-Team Doctor Notes'}
              </span>
            </h2>
            <p className="text-xs text-[var(--mute)] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                {ar
                  ? 'خاصة بفريق الأطباء والمعالجين المتابعين لهذا المريض فقط — لا تظهر للمريض أو الأسرة.'
                  : 'Private to active doctors and therapists linked to this patient — never shown to the patient or family.'}
              </span>
            </p>
          </div>
          <span className="text-xs font-medium text-[var(--primary)] bg-[var(--primary-soft)] px-2.5 py-1 rounded-[8px]">
            {getDoctorRoleLabel(doctorRole, locale)}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 pt-1">
          <div className="flex flex-wrap gap-2">
            {DOCTOR_NOTE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-medium cursor-pointer border transition-colors ${
                  category === c.id
                    ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                    : 'bg-[var(--bg)] text-[var(--ink-2)] border-[var(--line)] hover:border-[var(--primary)]/40'
                }`}
              >
                {ar ? c.ar : c.en}
              </button>
            ))}
          </div>

          {/* Voice Dictation & AI Polish Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-[14px] bg-[var(--sand-card)]/65 border border-[var(--line)]">
            <div className="flex flex-wrap items-center gap-2">
              {isListening ? (
                <button
                  type="button"
                  onClick={stopDictation}
                  className="min-h-[40px] px-3.5 rounded-full bg-[var(--coral)] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90"
                >
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{ar ? 'إيقاف' : 'Stop'}</span>
                  <span className="font-code tabular-nums opacity-90">
                    {formatDuration(elapsedSec)}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startLiveDictation}
                  disabled={transcribing || enhancing || saving}
                  className="min-h-[40px] px-3.5 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-55 transition-opacity"
                >
                  <Mic className="w-4 h-4" strokeWidth={1.9} />
                  <span>{ar ? 'إملاء صوتي مباشر' : 'Live Voice Note'}</span>
                </button>
              )}

              {/* Quick Voice Language Toggle */}
              <div
                className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5"
                role="group"
                aria-label={ar ? 'لغة الإملاء الصوتي' : 'Voice dictation language'}
              >
                {(['ar', 'en'] as const).map((lng) => (
                  <button
                    key={lng}
                    type="button"
                    disabled={isListening}
                    onClick={() => setVoiceLang(lng)}
                    className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-60 ${
                      voiceLang === lng
                        ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                        : 'text-[var(--mute)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {lng === 'ar' ? 'عربي' : 'EN'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleManualEnhance}
                disabled={isListening || transcribing || enhancing || text.trim().length < 3}
                className="min-h-[40px] px-3 rounded-full border border-[var(--primary)]/35 bg-[var(--surface)] text-[var(--primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--primary-soft)]/50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {enhancing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" strokeWidth={1.85} />
                )}
                <span>
                  {enhancing
                    ? ar
                      ? 'جاري التحسين…'
                      : 'Enhancing…'
                    : ar
                      ? 'تحسين الصياغة'
                      : 'Enhance with AI'}
                </span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (voiceMode === 'idle') {
                  sessionBaseRef.current = e.target.value;
                }
              }}
              maxLength={2000}
              rows={4}
              placeholder={
                ar
                  ? 'اكتب ملاحظة مهنية أو اضغط «إملاء صوتي مباشر» للتحدث وتحويل كلامك تلقائيًا لنص محسن…'
                  : 'Write a clinical handover note, or tap "Live Voice Note" to dictate and auto-polish grammar…'
              }
              className="w-full p-3.5 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] text-sm leading-relaxed resize-y min-h-[108px] focus:outline-none focus:border-[var(--primary)]"
            />

            {/* Live Interim Transcript Preview */}
            {voiceMode === 'live' && (
              <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--primary-soft)]/55 border border-[var(--primary)]/25 text-xs text-[var(--ink)] flex items-start gap-2">
                <span className="w-2 h-2 rounded-full bg-[var(--coral)] animate-pulse mt-1 shrink-0" />
                <p className="leading-relaxed">
                  {interimText ? (
                    <>
                      <span className="font-medium text-[var(--primary)] me-1.5">
                        {ar ? 'مباشر:' : 'Live:'}
                      </span>
                      <span className="italic">{interimText}</span>
                    </>
                  ) : (
                    <span className="text-[var(--ink-2)]">
                      {ar
                        ? 'أستمع الآن… تحدّث بوضوح وستظهر كلماتك فورًا.'
                        : 'Listening… speak clearly and your words will appear live.'}
                    </span>
                  )}
                </p>
              </div>
            )}

            {voiceMode === 'fallback_record' && (
              <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--warm-soft)]/60 border border-[var(--coral)]/30 text-xs text-[var(--ink)] flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[var(--coral)] animate-pulse shrink-0" />
                <span>
                  {ar
                    ? 'جاري تسجيل الملاحظة الصوتية… اضغط «إيقاف» لتحويلها لنص ثم اضغط «تحسين الصياغة» عند الرغبة.'
                    : 'Recording voice note… tap "Stop" to transcribe, then tap "Enhance with AI" when ready.'}
                </span>
              </div>
            )}

            {(transcribing || enhancing) && (
              <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--primary-soft)]/50 border border-[var(--primary)]/25 text-xs text-[var(--primary)] font-medium flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>
                  {transcribing
                    ? ar
                      ? 'جاري تحويل التسجيل الصوتي إلى نص…'
                      : 'Transcribing your voice recording…'
                    : ar
                      ? 'جاري تحسين القواعد وبنية الجملة بالذكاء الاصطناعي…'
                      : 'Polishing grammar and sentence structure with AI…'}
                </span>
              </div>
            )}

            {voiceNotice && !transcribing && !enhancing && (
              <p className="text-xs text-[var(--ink-2)]">{voiceNotice}</p>
            )}

            {/* Enhanced Review & Undo Strip */}
            {enhancedState && !enhancing && !isListening && (
              <div className="rounded-[12px] bg-[var(--sage-soft)]/55 border border-[var(--sage)]/30 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sage)]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {enhancedState.changed
                        ? ar
                          ? 'تم تحسين الصياغة والنحو مع الحفاظ على المعنى الطبي.'
                          : 'Grammar & sentence structure enhanced — clinical meaning preserved.'
                        : ar
                          ? 'الصياغة سليمة وواضحة بالفعل.'
                          : 'Your wording is already clear and grammatical.'}
                    </span>
                  </span>
                  {enhancedState.changed && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setEnhancedState((prev) =>
                            prev ? { ...prev, showOriginal: !prev.showOriginal } : prev
                          )
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer px-2 py-1 rounded-[8px] hover:bg-[var(--surface)]/70"
                      >
                        {enhancedState.showOriginal ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {enhancedState.showOriginal
                            ? ar
                              ? 'إخفاء الأصل'
                              : 'Hide original'
                            : ar
                              ? 'عرض الأصل'
                              : 'Compare original'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRestoreOriginal}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--primary)] hover:underline cursor-pointer px-2 py-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{ar ? 'استرجاع الأصل' : 'Restore original'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {enhancedState.showOriginal && enhancedState.changed && (
                  <div className="pt-2 border-t border-[var(--sage)]/20 text-xs text-[var(--ink-2)] whitespace-pre-wrap leading-relaxed">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--mute)] mb-1">
                      {ar ? 'النص الأصلي قبل التحسين' : 'Original text before enhancement'}
                    </span>
                    {enhancedState.original}
                  </div>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs text-[var(--danger)] leading-relaxed">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-[var(--mute)] tabular-nums">
              {text.length}/2000
            </span>
            <Button
              type="submit"
              variant="primary"
              disabled={saving || transcribing || enhancing || (!isListening && !text.trim())}
            >
              {isListening ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{ar ? 'إيقاف الإملاء' : 'Stop Listening'}</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" strokeWidth={1.75} />
                  <span>
                    {saving
                      ? ar
                        ? 'جاري الحفظ…'
                        : 'Saving…'
                      : ar
                        ? 'إرسال للفريق'
                        : 'Post to Care Team'}
                  </span>
                </>
              )}
            </Button>
          </div>
        </form>
      </Card>

      {notes.length === 0 ? (
        <Card className="text-sm text-[var(--mute)] py-8 text-center">
          {ar
            ? 'لا توجد ملاحظات متبادلة بين الأطباء لهذا المريض حتى الآن.'
            : 'No care-team notes for this patient yet.'}
        </Card>
      ) : (
        <div className="space-y-3">
          {notes.map((n) => (
            <Card key={n.id} className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-sm text-[var(--ink)]">
                    {ar ? `د. ${n.authorName}` : `Dr. ${n.authorName}`}
                  </span>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--primary-soft)] text-[var(--primary)] font-medium">
                    {getDoctorRoleLabel(n.authorRole, locale)}
                  </span>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--bg)] border border-[var(--line)] text-[var(--ink-2)]">
                    {getCategoryLabel(n.category)}
                  </span>
                  <span className="text-[var(--mute)] tabular-nums">
                    {formatNoteTime(n.createdAt, locale)}
                  </span>
                </div>

                {n.authorUid === doctorUid && (
                  <button
                    type="button"
                    disabled={deletingId === n.id}
                    onClick={() => handleDelete(n.id)}
                    className="text-[var(--mute)] hover:text-[var(--danger)] p-1 rounded-[8px] cursor-pointer disabled:opacity-50"
                    title={ar ? 'حذف الملاحظة' : 'Delete note'}
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                )}
              </div>

              <p className="text-sm text-[var(--ink)] whitespace-pre-wrap leading-relaxed">
                {n.text}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
