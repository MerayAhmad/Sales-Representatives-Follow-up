import { apiFetch, getAuthToken, syncClientRecord } from './api';
import {
  deleteOutboxClient,
  deleteOutboxReport,
  getOutboxClients,
  getOutboxReports,
  saveOutboxClient,
  saveOutboxReport,
} from './offlineDb';
import {
  CLIENT_TYPE_LABELS,
  CURRENCY_LABELS,
  FINANCIAL_TYPE_LABELS,
  NO_FINANCIAL_REASON_LABELS,
  REVIEW_STATUS_LABELS,
  VISIT_OUTCOME_LABELS,
  VOICE_CATEGORY_LABELS,
  type ClientRecord,
  type LocalOutboxClient,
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
      clientName: client.clientName,
      clientType: client.clientType,
      clientPhone: client.clientPhone,
      governorate: client.governorate,
      area: client.area,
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

  // Sync any pending clients first so client references exist on the server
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
    'معرف العميل',
    'اسم العميل',
    'نوع العميل',
    'هاتف العميل',
    'المحافظة',
    'المدينة / القرية / الحي',
    'المندوب',
    'المشرف المسؤول',
    'المحاسب المسؤول',
    'خط العرض (Lat)',
    'خط الطول (Lng)',
    'تاريخ الإضافة',
  ];

  const rows = clients.map((c) => [
    c.id,
    c.clientName,
    CLIENT_TYPE_LABELS[c.clientType] || c.clientType,
    c.clientPhone,
    c.governorate,
    c.area,
    c.repName,
    c.supervisorName || 'غير مربوط',
    c.accountantName || 'غير مربوط',
    c.hasGps ? c.gpsLat.toFixed(6) : '',
    c.hasGps ? c.gpsLng.toFixed(6) : '',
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
