import { apiFetch, getAuthToken } from './api';
import { deleteOutboxReport, getOutboxReports, saveOutboxReport } from './offlineDb';
import {
  CLIENT_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
  STOCK_AVAILABILITY_LABELS,
  VISIT_PURPOSE_LABELS,
  type LocalOutboxReport,
  type UserProfile,
  type VisitReport,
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
        governorate: report.governorate,
        area: report.area,
        clientName: report.clientName,
        clientType: report.clientType,
        clientPhone: report.clientPhone,
        visitPurpose: report.visitPurpose,
        products: report.products,
        stockAvailability: report.stockAvailability,
        orderValueSyp: report.orderValueSyp,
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

export function exportReportsToCsv(
  reports: VisitReport[],
  filenamePrefix = 'akbaytara_reports'
): void {
  const headers = [
    'معرف التقرير',
    'تاريخ الزيارة',
    'اسم المندوب',
    'المشرف المسؤول',
    'المحافظة',
    'المنطقة / القرية',
    'اسم العميل / الصيدلية / المزرعة',
    'نوع العميل',
    'هاتف العميل',
    'هدف الزيارة',
    'الأصناف البيطرية',
    'توفر الأصناف',
    'قيمة الطلبية (ل.س)',
    'توفر GPS',
    'خط العرض (Lat)',
    'خط الطول (Lng)',
    'دقة GPS (متر)',
    'عدد الصور',
    'ملاحظات المندوب',
    'حالة المراجعة',
    'ملاحظات المشرف',
    'تاريخ المراجعة',
  ];

  const escapeCsv = (val: string | number | boolean) => {
    const str = String(val ?? '').replace(/\r?\n/g, ' ');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = reports.map((r) => [
    r.clientReportId,
    new Date(r.visitedAtIso).toLocaleString('ar-SY'),
    r.repName,
    r.supervisorName || 'غير مربوط',
    r.governorate,
    r.area,
    r.clientName,
    CLIENT_TYPE_LABELS[r.clientType] || r.clientType,
    r.clientPhone,
    VISIT_PURPOSE_LABELS[r.visitPurpose] || r.visitPurpose,
    r.products.join(' | '),
    STOCK_AVAILABILITY_LABELS[r.stockAvailability] || r.stockAvailability,
    r.orderValueSyp,
    r.hasGps ? 'نعم' : 'لا',
    r.hasGps ? r.gpsLat.toFixed(6) : '',
    r.hasGps ? r.gpsLng.toFixed(6) : '',
    r.hasGps ? Math.round(r.gpsAccuracy) : '',
    r.photoCount,
    r.notes,
    REVIEW_STATUS_LABELS[r.reviewStatus] || r.reviewStatus,
    r.supervisorNotes,
    r.reviewedAtIso ? new Date(r.reviewedAtIso).toLocaleString('ar-SY') : '',
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join(
      '\n'
    );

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
