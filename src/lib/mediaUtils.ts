import type { JourneyGpsPoint, VisitPhotoDraft } from '../types/field';

export type CamScannerFilterMode = 'color_scan' | 'bw_scan' | 'original';

export function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function pickSupportedVideoMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function formatSecondsClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export async function captureInstantGpsPoint(): Promise<{
  point: JourneyGpsPoint;
  error?: string;
}> {
  const capturedAt = new Date().toISOString();
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return {
      point: {
        hasGps: false,
        gpsLat: 0,
        gpsLng: 0,
        gpsAccuracy: 0,
        timestampIso: capturedAt,
      },
      error: 'المتصفح الحالي لا يدعم تحديد الموقع الجغرافي (GPS).',
    };
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          point: {
            hasGps: true,
            gpsLat: Number(pos.coords.latitude.toFixed(6)),
            gpsLng: Number(pos.coords.longitude.toFixed(6)),
            gpsAccuracy: Math.round(pos.coords.accuracy || 0),
            timestampIso: new Date().toISOString(),
          },
        });
      },
      (err) => {
        let message = 'تعذر التقاط إحداثيات GPS حالياً.';
        if (err.code === err.PERMISSION_DENIED) {
          message = 'تم رفض صلاحية الموقع (GPS)، تم حفظ الوقت والتاريخ فقط.';
        } else if (err.code === err.TIMEOUT) {
          message = 'انتهت مهلة التقاط إشارة GPS، يمكنك إعادة المحاولة لاحقاً.';
        }
        resolve({
          point: {
            hasGps: false,
            gpsLat: 0,
            gpsLng: 0,
            gpsAccuracy: 0,
            timestampIso: capturedAt,
          },
          error: message,
        });
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 15000 }
    );
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المحدد.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

export async function applyCamScannerEffect(
  sourceDataUrl: string,
  mode: CamScannerFilterMode,
  rotationDeg = 0,
  caption = 'صورة مستند'
): Promise<VisitPhotoDraft> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('تعذر معالجة صورة المستند.'));
    el.src = sourceDataUrl;
  });

  const normalizedRot = ((rotationDeg % 360) + 360) % 360;
  const swapAxes = normalizedRot === 90 || normalizedRot === 270;
  const maxDim = 1150;

  let drawW = img.width;
  let drawH = img.height;
  if (drawW > maxDim || drawH > maxDim) {
    if (drawW >= drawH) {
      drawH = Math.round((drawH * maxDim) / drawW);
      drawW = maxDim;
    } else {
      drawW = Math.round((drawW * maxDim) / drawH);
      drawH = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = swapAxes ? drawH : drawW;
  canvas.height = swapAxes ? drawW : drawH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة أداة المسح الضوئي.');
  }

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((normalizedRot * Math.PI) / 180);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  if (mode !== 'original') {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;

    if (mode === 'color_scan') {
      // Document color scan: whiten paper highlights & sharpen ink contrast
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 188) {
          // Lift bright paper background cleanly
          data[i] = Math.min(255, Math.round(r + (255 - r) * 0.72));
          data[i + 1] = Math.min(255, Math.round(g + (255 - g) * 0.72));
          data[i + 2] = Math.min(255, Math.round(b + (255 - b) * 0.72));
        } else {
          // Increase contrast on text & stamps
          const factor = 1.38;
          data[i] = Math.max(0, Math.min(255, Math.round((r - 128) * factor + 120)));
          data[i + 1] = Math.max(0, Math.min(255, Math.round((g - 128) * factor + 120)));
          data[i + 2] = Math.max(0, Math.min(255, Math.round((b - 128) * factor + 120)));
        }
      }
    } else if (mode === 'bw_scan') {
      // Crisp B&W scanner contrast
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        let v: number;
        if (lum > 165) {
          v = 252;
        } else if (lum < 85) {
          v = 18;
        } else {
          v = Math.max(0, Math.min(255, Math.round((lum - 122) * 2.1 + 128)));
        }
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
      }
    }

    ctx.putImageData(imageData, 0, 0);
  }

  let quality = 0.78;
  let output = canvas.toDataURL('image/jpeg', quality);
  while (output.length > 420000 && quality > 0.35) {
    quality -= 0.09;
    output = canvas.toDataURL('image/jpeg', quality);
  }

  return {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    dataUrl: output,
    caption: caption.slice(0, 200),
    sizeKb: Math.round((output.length * 0.75) / 1024),
  };
}
