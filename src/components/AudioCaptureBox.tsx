import React, { useEffect, useRef, useState } from 'react';
import { Mic, RotateCcw, Square, Trash2 } from 'lucide-react';
import { formatSecondsClock, pickSupportedAudioMime } from '../lib/mediaUtils';
import type { VoiceNoteCategory, VoiceNoteDraft } from '../types/field';

interface AudioCaptureBoxProps {
  title: string;
  subtitle?: string;
  autoStart?: boolean;
  optional?: boolean;
  value: VoiceNoteDraft | null;
  category?: VoiceNoteCategory;
  onRecorded?: (draft: VoiceNoteDraft) => void;
  onChange?: (draft: VoiceNoteDraft | null) => void;
  onSkip?: () => void;
  skipLabel?: string;
}

export const AudioCaptureBox: React.FC<AudioCaptureBoxProps> = ({
  title,
  subtitle = 'الحد الأقصى للتسجيل الصوتي ٥ دقائق',
  autoStart = false,
  optional = true,
  value,
  category = 'both',
  onRecorded,
  onChange,
  onSkip,
  skipLabel = 'متابعة بدون تسجيل صوتي',
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const autoStartedRef = useRef(false);

  const stopTracks = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.onstop = null;
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore unmount stop errors
        }
      }
      stopTracks();
    };
  }, []);

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setVoiceError(null);
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceError('المتصفح الحالي لا يدعم التسجيل الصوتي المباشر.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;

      const preferredMime = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, {
        ...(preferredMime ? { mimeType: preferredMime } : {}),
        audioBitsPerSecond: 16000,
      });

      audioChunksRef.current = [];
      let elapsed = 0;
      setRecordSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stopTracks();
        const actualMime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: actualMime });
        if (blob.size === 0) {
          setVoiceError('لم يتم التقاط أي صوت. يرجى المحاولة مرة أخرى.');
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          if (dataUrl.length > 900000) {
            setVoiceError('حجم التسجيل الصوتي تجاوز الحد المسموح للحفظ، يرجى تسجيل رسالة أقصر.');
            return;
          }
          const draft: VoiceNoteDraft = {
            dataUrl,
            mimeType: actualMime,
            durationSec: Math.max(1, elapsed),
            category,
            sizeKb: Math.round(blob.size / 1024),
          };
          onChange?.(draft);
          onRecorded?.(draft);
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(500);
      setIsRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= 300) {
          stopRecording();
        }
      }, 1000);
    } catch {
      stopTracks();
      setVoiceError('تعذر الوصول إلى الميكروفون تلقائياً. اضغط على "بدء التسجيل الصوتي" أو اسمح بصلاحية الميكروفون.');
    }
  };

  useEffect(() => {
    if (autoStart && !value && !autoStartedRef.current) {
      autoStartedRef.current = true;
      void startRecording();
    }
  }, [autoStart, value]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-slate-900">{title}</p>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <span className="font-mono-tabular text-xs font-semibold text-slate-700">
          {isRecording
            ? `جاري التسجيل... ${formatSecondsClock(recordSeconds)} / 05:00`
            : value
            ? `مدة المقطع: ${value.durationSec} ثانية`
            : 'جاهز للتسجيل'}
        </span>
      </div>

      {!value ? (
        <div className="flex flex-wrap items-center gap-2.5">
          {!isRecording ? (
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Mic className="h-4 w-4" />
              <span>بدء التسجيل الصوتي</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>إيقاف التسجيل وحفظ البيانات</span>
            </button>
          )}

          {optional && onSkip && !isRecording && (
            <button
              type="button"
              onClick={onSkip}
              className="min-h-[46px] rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {skipLabel}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5 rounded-xl border border-teal-200 bg-white p-3.5">
          <audio controls src={value.dataUrl} className="w-full" />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-teal-800">
              تم حفظ التسجيل ({value.durationSec} ثانية · {value.sizeKb} KB)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onChange?.(null);
                  void startRecording();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>إعادة التسجيل</span>
              </button>
              <button
                type="button"
                onClick={() => onChange?.(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 font-medium text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {voiceError && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {voiceError}
        </p>
      )}
    </div>
  );
};
