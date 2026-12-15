import React, { useEffect, useState } from 'react';
import { Check, Loader2, RotateCw, ScanLine, X } from 'lucide-react';
import {
  applyCamScannerEffect,
  type CamScannerFilterMode,
} from '../lib/mediaUtils';
import type { VisitPhotoDraft } from '../types/field';

interface CamScannerModalProps {
  sourceDataUrl: string | null;
  caption?: string;
  onCancel: () => void;
  onConfirm: (scanned: VisitPhotoDraft) => void;
}

export const CamScannerModal: React.FC<CamScannerModalProps> = ({
  sourceDataUrl,
  caption = 'صورة المستند (CamScan)',
  onCancel,
  onConfirm,
}) => {
  const [mode, setMode] = useState<CamScannerFilterMode>('color_scan');
  const [rotation, setRotation] = useState(0);
  const [previewDraft, setPreviewDraft] = useState<VisitPhotoDraft | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sourceDataUrl) return;
    let active = true;
    setProcessing(true);
    setError(null);
    applyCamScannerEffect(sourceDataUrl, mode, rotation, caption)
      .then((draft) => {
        if (active) setPreviewDraft(draft);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'تعذر معالجة المستند.');
        }
      })
      .finally(() => {
        if (active) setProcessing(false);
      });
    return () => {
      active = false;
    };
  }, [sourceDataUrl, mode, rotation, caption]);

  if (!sourceDataUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      onClick={onCancel}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ScanLine className="h-5 w-5 text-teal-700" />
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                الماسح الضوئي للمستندات (CamScan)
              </h3>
              <p className="text-[11px] text-slate-500">
                تحسين وضوح الفواتير والمستندات وتدويرها قبل الحفظ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="إغلاق الماسح"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-900/95 p-4">
          <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden rounded-xl bg-slate-950">
            {processing && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-slate-950/60 text-white">
                <Loader2 className="h-6 w-6 animate-spin" />
                <span className="text-xs font-medium">جاري تحسين وضوح المستند...</span>
              </div>
            )}
            {error ? (
              <p className="p-6 text-center text-xs text-red-300">{error}</p>
            ) : previewDraft ? (
              <img
                src={previewDraft.dataUrl}
                alt="معاينة المستند الممسوح"
                className="max-h-[52vh] w-auto object-contain"
              />
            ) : null}
          </div>
        </div>

        <div className="space-y-3 border-t border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['color_scan', 'مسح ملون واضح'],
                  ['bw_scan', 'أبيض وأسود (وثيقة)'],
                  ['original', 'الأصلية'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setMode(val)}
                  className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === val
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>تدوير ٩٠°</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="font-mono-tabular text-xs text-slate-500">
              {previewDraft ? `الحجم بعد الضغط: ${previewDraft.sizeKb} KB` : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[42px] rounded-xl border border-slate-200 px-4 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!previewDraft || processing}
                onClick={() => previewDraft && onConfirm(previewDraft)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>اعتماد المستند</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
