import { apiFetch, getAuthToken, syncClientRecord } from './api';
import {
  deleteOutboxClient,
  deleteOutboxJourney,
  deleteOutboxReport,
  generateMediaId,
  getOutboxClients,
  getOutboxJourneys,
  getOutboxReports,
  saveOutboxClient,
  saveOutboxJourney,
  saveOutboxReport,
} from './offlineDb';
import {
  ACTIVE_MOVEMENT_TX_LABELS,
  CLIENT_TYPE_LABELS,
  CURRENCY_LABELS,
  FINANCIAL_TYPE_LABELS,
  JOURNEY_EVENT_LABELS,
  NO_FINANCIAL_REASON_LABELS,
  REVIEW_STATUS_LABELS,
  VISIT_OUTCOME_LABELS,
  VOICE_CATEGORY_LABELS,
  formatClientTypeLabel,
  type ClientRecord,
  type JourneyEventSummary,
  type JourneyMediaRef,
  type JourneyReport,
  type LocalOutboxClient,
  type LocalOutboxJourney,
  type LocalOutboxReport,
  type UserProfile,
  type VisitReport,
  type VoiceNoteCategory,
} from '../types/field';

export async function fetchReports(scope: 'role' | 'mine' = 'role'): Promise<VisitReport[]> {
  const data = await apiFetch<{ reports: VisitReport[] }>(`/api/reports?scope=${scope}`);
  return data.reports || [];
}

export async function fetchReportPhotos(
  reportId: string
): Promise<{ id: string; dataUrl: string; caption: string }[]> {
  const data = await apiFetch<{ photos: { id: string; dataUrl: string; caption: string }[] }>(
    `/api/reports/${encodeURIComponent(reportId)}/photos`
  );
  return data.photos || [];
}

export async function fetchReportVoiceNote(reportId: string): Promise<{
  dataUrl: string;
  mimeType: string;
  durationSec: number;
  category: VoiceNoteCategory;
} | null> {
  const data = await apiFetch<{
    voiceNote: {
      dataUrl: string;
      mimeType: string;
      durationSec: number;
      category: VoiceNoteCategory;
    } | null;
  }>(`/api/reports/${encodeURIComponent(reportId)}/voice-note`);
  return data.voiceNote || null;
}

// --- Field Journeys APIs ---
export async function fetchJourneys(scope: 'role' | 'mine' = 'role'): Promise<JourneyReport[]> {
  const data = await apiFetch<{ journeys: JourneyReport[] }>(`/api/journeys?scope=${scope}`);
  return data.journeys || [];
}

export async function fetchJourneyMedia(
  journeyId: string,
  mediaId: string
): Promise<{
  mediaId: string;
  kind: 'voice' | 'photo' | 'video';
  mimeType: string;
  durationSec: number;
  caption: string;
  dataUrl: string;
}> {
  return apiFetch(
    `/api/journeys/${encodeURIComponent(journeyId)}/media/${encodeURIComponent(mediaId)}`
  );
}

export async function updateJourneyReview(
  journeyId: string,
  reviewStatus: 'pending' | 'approved',
  supervisorNotes: string
): Promise<void> {
  await apiFetch(`/api/journeys/${encodeURIComponent(journeyId)}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ reviewStatus, supervisorNotes }),
  });
}

export async function deleteSyncedJourney(journeyId: string): Promise<void> {
  await apiFetch(`/api/journeys/${encodeURIComponent(journeyId)}`, {
    method: 'DELETE',
  });
}

export async function syncSingleOutboxClient(client: LocalOutboxClient): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (!getAuthToken()) {
    await saveOutboxClient({
      ...client,
      syncState: 'sync_error',
      lastError: 'يلزم تأكيد تسجيل الدخول للمزامنة مع الخادم.',
    });
    return false;
  }

  try {
    await saveOutboxClient({ ...client, syncState: 'syncing', lastError: undefined });
    await syncClientRecord({
      id: client.id,
      accountCode: client.accountCode || '',
      clientName: client.clientName,
      clientType: client.clientType,
      clientTypeCustom: client.clientTypeCustom || '',
      clientPhone: client.clientPhone,
      governorate: client.governorate,
      area: client.area,
      debtBalanceUsd: Number(client.debtBalanceUsd) || 0,
      hasGps: client.hasGps,
      gpsLat: client.gpsLat,
      gpsLng: client.gpsLng,
      gpsAccuracy: client.gpsAccuracy,
      createdAt: client.createdAt,
    });
    await deleteOutboxClient(client.id);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'فشلت مزامنة العميل مؤقتاً';
    await saveOutboxClient({
      ...client,
      syncState: 'sync_error',
      lastError: message.slice(0, 200),
    });
    return false;
  }
}

export async function syncAllPendingClients(user: UserProfile): Promise<{
  synced: number;
  failed: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  if (!getAuthToken()) {
    return { synced: 0, failed: 0 };
  }

  const queue = await getOutboxClients(user.uid);
  let synced = 0;
  let failed = 0;
  for (const item of queue) {
    const ok = await syncSingleOutboxClient(item);
    if (ok) synced += 1;
    else failed += 1;
  }
  return { synced, failed };
}

export async function syncSingleOutboxJourney(
  journey: LocalOutboxJourney
): Promise<{ ok: boolean; tripCode?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false };
  }
  if (!getAuthToken()) {
    await saveOutboxJourney({
      ...journey,
      syncState: 'sync_error',
      lastError: 'يلزم إعادة تسجيل الدخول للمزامنة مع الخادم.',
      updatedAtIso: new Date().toISOString(),
    });
    return { ok: false };
  }

  try {
    await saveOutboxJourney({ ...journey, syncState: 'syncing', lastError: undefined });

    const mediaQueue: {
      mediaId: string;
      kind: 'voice' | 'photo' | 'video';
      mimeType: string;
      durationSec: number;
      caption: string;
      dataUrl: string;
    }[] = [];

    let startVoiceMedia: JourneyMediaRef | null = null;
    if (journey.startVoiceNote?.dataUrl) {
      const mId = generateMediaId('svoice');
      startVoiceMedia = {
        mediaId: mId,
        kind: 'voice',
        mimeType: journey.startVoiceNote.mimeType,
        durationSec: journey.startVoiceNote.durationSec,
        caption: 'التسجيل الصوتي لبدء الرحلة',
        sizeKb: journey.startVoiceNote.sizeKb,
      };
      mediaQueue.push({
        mediaId: mId,
        kind: 'voice',
        mimeType: journey.startVoiceNote.mimeType,
        durationSec: journey.startVoiceNote.durationSec,
        caption: 'التسجيل الصوتي لبدء الرحلة',
        dataUrl: journey.startVoiceNote.dataUrl,
      });
    }

    let endVoiceMedia: JourneyMediaRef | null = null;
    if (journey.endVoiceNote?.dataUrl) {
      const mId = generateMediaId('evoice');
      endVoiceMedia = {
        mediaId: mId,
        kind: 'voice',
        mimeType: journey.endVoiceNote.mimeType,
        durationSec: journey.endVoiceNote.durationSec,
        caption: 'التسجيل الصوتي لإنهاء الرحلة',
        sizeKb: journey.endVoiceNote.sizeKb,
      };
      mediaQueue.push({
        mediaId: mId,
        kind: 'voice',
        mimeType: journey.endVoiceNote.mimeType,
        durationSec: journey.endVoiceNote.durationSec,
        caption: 'التسجيل الصوتي لإنهاء الرحلة',
        dataUrl: journey.endVoiceNote.dataUrl,
      });
    }

    const eventSummaries: JourneyEventSummary[] = journey.events.map((ev) => {
      let voiceMedia: JourneyMediaRef | null = null;
      if (ev.voiceNote?.dataUrl) {
        const mId = generateMediaId('voice');
        voiceMedia = {
          mediaId: mId,
          kind: 'voice',
          mimeType: ev.voiceNote.mimeType,
          durationSec: ev.voiceNote.durationSec,
          caption: 'تسجيل صوتي',
          sizeKb: ev.voiceNote.sizeKb,
        };
        mediaQueue.push({
          mediaId: mId,
          kind: 'voice',
          mimeType: ev.voiceNote.mimeType,
          durationSec: ev.voiceNote.durationSec,
          caption: 'تسجيل صوتي',
          dataUrl: ev.voiceNote.dataUrl,
        });
      }

      const photoMedia: JourneyMediaRef[] = (ev.photos || []).map((p) => {
        const mId = p.id || generateMediaId('photo');
        mediaQueue.push({
          mediaId: mId,
          kind: 'photo',
          mimeType: 'image/jpeg',
          durationSec: 0,
          caption: p.caption || 'صورة مرفقة',
          dataUrl: p.dataUrl,
        });
        return {
          mediaId: mId,
          kind: 'photo',
          mimeType: 'image/jpeg',
          durationSec: 0,
          caption: p.caption || 'صورة مرفقة',
          sizeKb: p.sizeKb,
        };
      });

      let videoMedia: JourneyMediaRef | null = null;
      if (ev.video?.dataUrl) {
        const mId = ev.video.id || generateMediaId('video');
        videoMedia = {
          mediaId: mId,
          kind: 'video',
          mimeType: ev.video.mimeType,
          durationSec: ev.video.durationSec,
          caption: 'فيديو قصير',
          sizeKb: ev.video.sizeKb,
        };
        mediaQueue.push({
          mediaId: mId,
          kind: 'video',
          mimeType: ev.video.mimeType,
          durationSec: ev.video.durationSec,
          caption: 'فيديو قصير',
          dataUrl: ev.video.dataUrl,
        });
      }

      return {
        id: ev.id,
        type: ev.type,
        timestampIso: ev.timestampIso,
        hasGps: ev.hasGps,
        gpsLat: ev.gpsLat,
        gpsLng: ev.gpsLng,
        gpsAccuracy: ev.gpsAccuracy,
        notes: ev.notes || '',
        clientId: ev.clientId,
        clientAccountCode: ev.clientAccountCode,
        clientName: ev.clientName,
        clientType: ev.clientType,
        clientTypeCustom: ev.clientTypeCustom,
        clientPhone: ev.clientPhone,
        governorate: ev.governorate,
        area: ev.area,
        transactions: ev.transactions,
        serviceType: ev.serviceType,
        serviceTypeCustom: ev.serviceTypeCustom,
        voiceMedia,
        photoMedia,
        videoMedia,
      };
    });

    const syncRes = await apiFetch<{ ok: boolean; id: string; tripCode: string }>(
      '/api/journeys/sync',
      {
        method: 'POST',
        body: JSON.stringify({
          id: journey.id,
          governorate: journey.governorate,
          startPoint: journey.startPoint,
          startVoiceMedia,
          endPoint: journey.endPoint,
          endVoiceMedia,
          events: eventSummaries,
        }),
      }
    );

    for (const item of mediaQueue) {
      await apiFetch(`/api/journeys/${encodeURIComponent(journey.id)}/media`, {
        method: 'POST',
        body: JSON.stringify(item),
      });
    }

    await deleteOutboxJourney(journey.id);
    return { ok: true, tripCode: syncRes.tripCode };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'فشلت مزامنة الرحلة مؤقتاً';
    await saveOutboxJourney({
      ...journey,
      syncState: 'sync_error',
      lastError: message.slice(0, 200),
      updatedAtIso: new Date().toISOString(),
    });
    return { ok: false };
  }
}

export async function syncAllPendingJourneys(user: UserProfile): Promise<{
  synced: number;
  failed: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  if (!getAuthToken()) {
    return { synced: 0, failed: 0 };
  }

  await syncAllPendingClients(user);

  const allLocal = await getOutboxJourneys(user.uid);
  const queue = allLocal.filter(
    (item) =>
      item.phase === 'ready_to_sync' &&
      (item.syncState === 'pending_sync' || item.syncState === 'sync_error')
  );

  let synced = 0;
  let failed = 0;
  for (const item of queue) {
    const res = await syncSingleOutboxJourney(item);
    if (res.ok) synced += 1;
    else failed += 1;
  }
  return { synced, failed };
}

export async function syncSingleOutboxReport(
  report: LocalOutboxReport,
  _user: UserProfile
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (!getAuthToken()) {
    await saveOutboxReport({
      ...report,
      syncState: 'sync_error',
      lastError: 'يلزم إعادة تسجيل الدخول بكلمة المرور للمزامنة مع الخادم.',
      updatedAtIso: new Date().toISOString(),
    });
    return false;
  }

  try {
    await saveOutboxReport({ ...report, syncState: 'syncing', lastError: undefined });

    await apiFetch('/api/reports/sync', {
      method: 'POST',
      body: JSON.stringify({
        clientReportId: report.clientReportId,
        clientId: report.clientId || '',
        reportCategory: report.reportCategory || 'visit',
        visitOutcomeType: report.visitOutcomeType || '',
        noFinancialReasons: report.noFinancialReasons || [],
        governorate: report.governorate,
        area: report.area,
        clientName: report.clientName,
        clientType: report.clientType,
        clientPhone: report.clientPhone,
        financialTypes: report.financialTypes,
        invoiceAmount: report.invoiceAmount,
        invoiceCurrency: report.invoiceCurrency,
        voiceNote: report.voiceNote
          ? {
              dataUrl: report.voiceNote.dataUrl,
              mimeType: report.voiceNote.mimeType,
              durationSec: report.voiceNote.durationSec,
              category: report.voiceNote.category,
            }
          : null,
        notes: report.notes,
        hasGps: report.hasGps,
        gpsLat: report.gpsLat,
        gpsLng: report.gpsLng,
        gpsAccuracy: report.gpsAccuracy,
        visitedAtIso: report.visitedAtIso,
        photos: report.photos.slice(0, 3).map((p) => ({
          id: p.id,
          dataUrl: p.dataUrl,
          caption: p.caption,
        })),
      }),
    });

    await deleteOutboxReport(report.clientReportId);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'فشلت المزامنة مؤقتاً';
    await saveOutboxReport({
      ...report,
      syncState: 'sync_error',
      lastError: message.slice(0, 200),
      updatedAtIso: new Date().toISOString(),
    });
    return false;
  }
}

export async function syncAllPendingReports(user: UserProfile): Promise<{
  synced: number;
  failed: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  if (!getAuthToken()) {
    return { synced: 0, failed: 0 };
  }

  await syncAllPendingClients(user);

  const allLocal = await getOutboxReports(user.uid);
  const queue = allLocal.filter(
    (item) => item.syncState === 'pending_sync' || item.syncState === 'sync_error'
  );

  let synced = 0;
  let failed = 0;
  for (const item of queue) {
    const ok = await syncSingleOutboxReport(item, user);
    if (ok) synced += 1;
    else failed += 1;
  }
  return { synced, failed };
}

export async function updateReportReview(
  reportId: string,
  reviewStatus: 'pending' | 'approved' | 'follow_up',
  supervisorNotes: string
): Promise<void> {
  await apiFetch(`/api/reports/${encodeURIComponent(reportId)}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ reviewStatus, supervisorNotes }),
  });
}

export async function deleteSyncedReport(reportId: string): Promise<void> {
  await apiFetch(`/api/reports/${encodeURIComponent(reportId)}`, {
    method: 'DELETE',
  });
}

function escapeCsvCell(val: string | number | boolean): string {
  const str = String(val ?? '').replace(/\r?\n/g, ' ');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportJourneysToCsv(
  journeys: JourneyReport[],
  filenamePrefix = 'akbaytara_journeys'
): void {
  const headers = [
    'رقم الرحلة',
    'تاريخ البدء',
    'تاريخ الانتهاء',
    'المندوب',
    'المشرف المسؤول',
    'المحاسب المشرف',
    'المحافظة',
    'عدد الحركات',
    'الصوتيات',
    'الصور',
    'الفيديوهات',
    'نقاط GPS',
    'ملخص الحركات والعملاء',
    'الحالة',
    'ملاحظات المشرف',
  ];

  const rows = journeys.map((j) => {
    const eventsSummary = j.events
      .map((ev) => {
        const label = JOURNEY_EVENT_LABELS[ev.type] || ev.type;
        const clientPart = ev.clientName ? ` (${ev.clientName})` : '';
        const txPart =
          ev.transactions && ev.transactions.length > 0
            ? ` [${ev.transactions
                .map(
                  (t) =>
                    `${ACTIVE_MOVEMENT_TX_LABELS[t.type]}: ${t.amount} ${t.currency === 'USD' ? '$' : 'ل.س'}`
                )
                .join('، ')}]`
            : '';
        return `${label}${clientPart}${txPart}`;
      })
      .join(' | ');

    return [
      j.tripCode,
      new Date(j.startedAtIso).toLocaleString('ar-SY'),
      j.endedAtIso ? new Date(j.endedAtIso).toLocaleString('ar-SY') : '',
      j.repName,
      j.supervisorName || 'غير مربوط',
      j.accountantName || 'غير مربوط',
      j.governorate,
      j.eventCount,
      j.audioCount,
      j.photoCount,
      j.videoCount,
      j.gpsCount,
      eventsSummary,
      REVIEW_STATUS_LABELS[j.reviewStatus] || j.reviewStatus,
      j.supervisorNotes,
    ];
  });

  const csvContent =
    '\uFEFF' +
    [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) => row.map(escapeCsvCell).join(',')),
    ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}_${dateTag}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportJourneysToJson(
  journeys: JourneyReport[],
  filenamePrefix = 'akbaytara_journeys'
): void {
  const blob = new Blob([JSON.stringify(journeys, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}_${dateTag}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportReportsToCsv(
  reports: VisitReport[],
  filenamePrefix = 'akbaytara_reports'
): void {
  const headers = [
    'معرف التقرير',
    'تاريخ ووقت التسجيل',
    'نوع النموذج',
    'اسم المندوب',
    'المشرف المسؤول',
    'المحاسب المسؤول',
    'اسم العميل / البيان',
    'نوع العميل',
    'هاتف العميل',
    'المحافظة',
    'المدينة / القرية / الحي',
    'نتيجة الزيارة',
    'نوع الحركة المالية / السبب',
    'قيمة الفاتورة',
    'العملة',
    'ملاحظة صوتية',
    'توفر GPS',
    'خط العرض (Lat)',
    'خط الطول (Lng)',
    'دقة GPS (متر)',
    'عدد الصور',
    'ملاحظات نصية',
    'حالة المراجعة',
    'ملاحظات المشرف',
    'تاريخ المراجعة',
  ];

  const rows = reports.map((r) => {
    const isPersonalStop = r.reportCategory === 'personal_stop';
    const outcomeText = isPersonalStop
      ? 'توقف لأسباب خاصة'
      : r.visitOutcomeType
      ? VISIT_OUTCOME_LABELS[r.visitOutcomeType]
      : r.financialTypes && r.financialTypes.length > 0
      ? VISIT_OUTCOME_LABELS.with_financial
      : '—';
    const detailText = isPersonalStop
      ? 'توقف لأسباب خاصة'
      : r.visitOutcomeType === 'without_financial'
      ? (r.noFinancialReasons || [])
          .map((nr) => NO_FINANCIAL_REASON_LABELS[nr] || nr)
          .join(' + ')
      : (r.financialTypes || []).map((ft) => FINANCIAL_TYPE_LABELS[ft] || ft).join(' + ');

    return [
      r.clientReportId,
      new Date(r.visitedAtIso).toLocaleString('ar-SY'),
      isPersonalStop ? 'توقف لأسباب خاصة' : 'زيارة ميدانية',
      r.repName,
      r.supervisorName || 'غير مربوط',
      r.accountantName || 'غير مربوط',
      r.clientName,
      isPersonalStop ? '—' : CLIENT_TYPE_LABELS[r.clientType] || r.clientType,
      r.clientPhone,
      r.governorate,
      r.area,
      outcomeText,
      detailText,
      r.invoiceAmount ?? r.orderValueSyp ?? 0,
      CURRENCY_LABELS[r.invoiceCurrency || 'SYP'] || 'ليرة سورية',
      r.hasVoiceNote
        ? `${VOICE_CATEGORY_LABELS[r.voiceNoteCategory || 'both']} (${r.voiceNoteDurationSec || 0}ث)`
        : 'لا يوجد',
      r.hasGps ? 'نعم' : 'لا',
      r.hasGps ? r.gpsLat.toFixed(6) : '',
      r.hasGps ? r.gpsLng.toFixed(6) : '',
      r.hasGps ? Math.round(r.gpsAccuracy) : '',
      r.photoCount,
      r.notes,
      REVIEW_STATUS_LABELS[r.reviewStatus] || r.reviewStatus,
      r.supervisorNotes,
      r.reviewedAtIso ? new Date(r.reviewedAtIso).toLocaleString('ar-SY') : '',
    ];
  });

  const csvContent =
    '\uFEFF' +
    [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) => row.map(escapeCsvCell).join(',')),
    ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}_${dateTag}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportClientsToCsv(
  clients: ClientRecord[],
  filenamePrefix = 'akbaytara_clients'
): void {
  const headers = [
    'رمز الحساب',
    'اسم العميل',
    'نوع العميل',
    'رصيد الحساب $ (قيمة الدين)',
    'هاتف العميل',
    'المحافظة',
    'العنوان / المنطقة',
    'المندوب',
    'مشرف المندوبين',
    'المحاسب المشرف',
    'تاريخ الإضافة',
  ];

  const rows = clients.map((c) => [
    c.accountCode || '',
    c.clientName,
    formatClientTypeLabel(c.clientType, c.clientTypeCustom),
    c.debtBalanceUsd ?? 0,
    c.clientPhone,
    c.governorate,
    c.area,
    c.repName,
    c.supervisorName || 'غير مربوط',
    c.accountantName || 'غير مربوط',
    c.createdAt ? new Date(c.createdAt).toLocaleString('ar-SY') : '',
  ]);

  const csvContent =
    '\uFEFF' +
    [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) => row.map(escapeCsvCell).join(',')),
    ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}_${dateTag}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportReportsToJson(
  reports: VisitReport[],
  filenamePrefix = 'akbaytara_reports'
): void {
  const blob = new Blob([JSON.stringify(reports, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}_${dateTag}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
