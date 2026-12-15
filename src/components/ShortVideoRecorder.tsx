import React, { useEffect, useRef, useState } from 'react';
import { Film, Square, Trash2, Upload, Video } from 'lucide-react';
import {
  formatSecondsClock,
  pickSupportedVideoMime,
  readFileAsDataUrl,
} from '../lib/mediaUtils';
import type { VideoDraft } from '../types/field';

interface ShortVideoRecorderProps {
  title?: string;
  helperText?: string;
  value: VideoDraft | null;
  onChange: (video: VideoDraft | null) => void;
}

const MAX_VIDEO_SECONDS = 25;
const MAX_DATAURL_CHARS = 4000000; // ~3.0 MB binary

export const ShortVideoRecorder: React.FC<ShortVideoRecorderProps> = ({
  title = 'إرسال فيديو قصير (اختياري) شكاوى أو اقتراحات',
  helperText = 'حتى ٢٥ ثانية (بحد أقصى ٣ ميغابايت)',
  value,
  onChange,
}) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [streamActive, setStreamActive] = useState(false);

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanupStream = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStreamActive(false);
  };

  useEffect(() => {
    return () => {
      cleanupStream();
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const startRecording = async () => {
    setError(null);
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('التسجيل المباشر غير متاح هنا. يمكنك اختيار فيديو قصير من الجهاز.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: true,
      });
      streamRef.current = stream;
      setStreamActive(true);

      window.setTimeout(() => {
        if (videoPreviewRef.current && streamRef.current) {
          videoPreviewRef.current.srcObject = streamRef.current;
          videoPreviewRef.current.play().catch(() => {
            // Ignore autoplay restriction
          });
        }
      }, 50);

      const mimeType = pickSupportedVideoMime();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 450000,
        audioBitsPerSecond: 32000,
      });

      chunksRef.current = [];
      let elapsed = 0;
      setSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        cleanupStream();
        const actualMime = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: actualMime });
        if (blob.size === 0) {
          setError('لم يتم تسجيل أي فيديو.');
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          if (dataUrl.length > MAX_DATAURL_CHARS) {
            setError('حجم الفيديو كبير جداً، يرجى تسجيل مقطع أقصر.');
            return;
          }
          onChange({
            id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            dataUrl,
            mimeType: actualMime,
            durationSec: Math.max(1, elapsed),
            sizeKb: Math.round(blob.size / 1024),
          });
        };
        reader.readAsDataURL(blob);
      };

      recorderRef.current = recorder;
      recorder.start(500);
      setRecording(true);

      timerRef.current = window.setInterval(() => {
        elapsed += 1;
        setSeconds(elapsed);
        if (elapsed >= MAX_VIDEO_SECONDS) {
          stopRecording();
        }
      }, 1000);
    } catch {
      cleanupStream();
      setError('يرجى السماح بالوصول إلى الكاميرا والميكروفون أو اختيار فيديو من المعرض.');
    }
  };

  const handleVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    if (file.size > 3 * 1024 * 1024) {
      setError('حجم ملف الفيديو يتجاوز ٣ ميغابايت، يرجى اختيار فيديو أقصر.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (dataUrl.length > MAX_DATAURL_CHARS) {
        setError('حجم ملف الفيديو يتجاوز الحد المسموح.');
        return;
      }
      onChange({
        id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        dataUrl,
        mimeType: file.type || 'video/mp4',
        durationSec: 0,
        sizeKb: Math.round(file.size / 1024),
      });
    } catch {
      setError('تعذر قراءة ملف الفيديو.');
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="text-xs text-slate-500">{helperText}</p>
        </div>
        {recording && (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-100 px-2.5 py-1 font-mono-tabular text-xs font-bold text-red-700">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-600" />
            <span>
              {formatSecondsClock(seconds)} / {formatSecondsClock(MAX_VIDEO_SECONDS)}
            </span>
          </span>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        capture="environment"
        onChange={handleVideoFile}
        className="hidden"
      />

      {streamActive && (
        <div className="overflow-hidden rounded-xl border border-slate-300 bg-black">
          <video
            ref={videoPreviewRef}
            muted
            playsInline
            className="max-h-56 w-full object-contain"
          />
        </div>
      )}

      {!value ? (
        <div className="flex flex-wrap gap-2.5">
          {!recording ? (
            <>
              <button
                type="button"
                onClick={startRecording}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Video className="h-4 w-4 text-teal-700" />
                <span>تصوير فيديو قصير</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Upload className="h-4 w-4 text-teal-700" />
                <span>اختيار فيديو من الجهاز</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>إيقاف وحفظ الفيديو</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5 rounded-xl border border-teal-200 bg-white p-3">
          <video controls src={value.dataUrl} className="max-h-56 w-full rounded-lg bg-black" />
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-teal-800">
              <Film className="h-4 w-4" />
              <span>
                فيديو محفوظ ({value.sizeKb} KB
                {value.durationSec > 0 ? ` · ${value.durationSec} ثانية` : ''})
              </span>
            </span>
            <button
              type="button"
              onClick={() => onChange(null)}
              className="inline-flex items-center gap-1 font-semibold text-red-600 hover:text-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>حذف الفيديو</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {error}
        </p>
      )}
    </div>
  );
};
