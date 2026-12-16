import type {
  AppNotification,
  ClientRecord,
  JourneyReport,
  UserProfile,
  VisitReport,
} from '../types/field';

// Session Bearer token held strictly in JS memory (never in localStorage or sessionStorage)
// Persistent login across app closes relies on the server-set HttpOnly session cookie.
let inMemoryToken: string | null = null;
let unauthorizedHandler: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: ((message: string) => void) | null) {
  unauthorizedHandler = handler;
}

export function normalizeServerUser(raw: Record<string, unknown>): UserProfile {
  const id = String(raw.id || raw.uid || '');
  const status = (raw.status as UserProfile['status']) || 'pending';
  return {
    id,
    uid: id,
    username: String(raw.username || ''),
    fullName: String(raw.fullName || ''),
    phone: String(raw.phone || ''),
    email: String(raw.email || ''),
    governorate: String(raw.governorate || 'دمشق'),
    territory: String(raw.territory || ''),
    role: (raw.role as UserProfile['role']) || 'rep',
    status,
    isActive: status === 'active',
    supervisorId: raw.supervisorId ? String(raw.supervisorId) : null,
    supervisorName: String(raw.supervisorName || ''),
    accountantId: raw.accountantId ? String(raw.accountantId) : null,
    accountantName: String(raw.accountantName || ''),
    unreadNotifications: Number(raw.unreadNotifications || 0),
    reportCount: raw.reportCount !== undefined ? Number(raw.reportCount) : undefined,
    clientCount: raw.clientCount !== undefined ? Number(raw.clientCount) : undefined,
    createdAt: raw.createdAt ? String(raw.createdAt) : undefined,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'akbaytara-spa');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  let res: Response;
  try {
    res = await fetch(url, { ...options, headers, credentials: 'include' });
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      await new Promise((r) => setTimeout(r, 700));
      res = await fetch(url, { ...options, headers, credentials: 'include' });
    }
  } catch {
    throw new ApiError(0, 'تعذر الاتصال بالخادم، يرجى التحقق من اتصال الإنترنت والمحاولة مجدداً.');
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!res.ok) {
    const fallbackMsg =
      res.status === 404
        ? 'خدمة النظام غير متاحة على هذا المسار.'
        : res.status === 413
        ? 'حجم البيانات المرسلة أكبر من الحد المسموح.'
        : res.status >= 500
        ? `حدث خطأ مؤقت في الخادم (${res.status})، يرجى المحاولة مرة أخرى.`
        : `تعذر تنفيذ الطلب (${res.status}).`;
    const msg =
      typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error : fallbackMsg;

    const isPublicAuthRoute =
      url.startsWith('/api/auth/login') ||
      url.startsWith('/api/auth/register') ||
      url.startsWith('/api/auth/bootstrap-admin') ||
      url.startsWith('/api/auth/bootstrap-status') ||
      url.startsWith('/api/auth/logout');
    if (res.status === 401 && inMemoryToken && !isPublicAuthRoute) {
      inMemoryToken = null;
      unauthorizedHandler?.(msg);
    }

    throw new ApiError(res.status, msg);
  }

  return parsed as T;
}

export async function fetchBootstrapStatus(): Promise<{
  adminExists: boolean;
  envAdminConfigured: boolean;
}> {
  return apiFetch('/api/auth/bootstrap-status');
}

export async function bootstrapAdminAccount(payload: {
  fullName: string;
  username: string;
  password: string;
  phone?: string;
  email?: string;
}): Promise<{ token: string; user: UserProfile }> {
  const data = await apiFetch<{ token: string; user: Record<string, unknown> }>(
    '/api/auth/bootstrap-admin',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  setAuthToken(data.token);
  return { token: data.token, user: normalizeServerUser(data.user) };
}

export async function registerUserAccount(payload: {
  fullName: string;
  username: string;
  password: string;
  governorate: string;
  territory?: string;
  phone?: string;
  email?: string;
  role: 'rep' | 'supervisor' | 'accountant';
}): Promise<{ token: string; user: UserProfile }> {
  const data = await apiFetch<{ token: string; user: Record<string, unknown> }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  setAuthToken(data.token);
  return { token: data.token, user: normalizeServerUser(data.user) };
}

export async function loginWithUsername(payload: {
  username: string;
  password: string;
}): Promise<{ token: string; user: UserProfile }> {
  const data = await apiFetch<{ token: string; user: Record<string, unknown> }>(
    '/api/auth/login',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  setAuthToken(data.token);
  return { token: data.token, user: normalizeServerUser(data.user) };
}

export async function logoutSession(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // Best-effort clear even if offline
  } finally {
    setAuthToken(null);
  }
}

export async function fetchCurrentUser(): Promise<UserProfile> {
  const data = await apiFetch<{ token?: string; user: Record<string, unknown> }>('/api/auth/me');
  if (typeof data.token === 'string' && data.token) {
    setAuthToken(data.token);
  }
  return normalizeServerUser(data.user);
}

export async function fetchNotifications(): Promise<AppNotification[]> {
  const data = await apiFetch<{ notifications: AppNotification[] }>('/api/notifications');
  return data.notifications || [];
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await apiFetch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'POST',
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiFetch('/api/notifications/read-all', { method: 'POST' });
}

export async function fetchReportById(reportId: string): Promise<VisitReport> {
  const data = await apiFetch<{ report: VisitReport }>(
    `/api/reports/${encodeURIComponent(reportId)}`
  );
  return data.report;
}

export async function fetchJourneyById(journeyId: string): Promise<JourneyReport> {
  const data = await apiFetch<{ journey: JourneyReport }>(
    `/api/journeys/${encodeURIComponent(journeyId)}`
  );
  return data.journey;
}

export async function fetchAdminUsers(): Promise<UserProfile[]> {
  const data = await apiFetch<{ users: Record<string, unknown>[] }>('/api/admin/users');
  return (data.users || []).map(normalizeServerUser);
}

export async function updateAdminUser(
  userId: string,
  updates: {
    status?: UserProfile['status'];
    role?: 'rep' | 'supervisor' | 'accountant';
    supervisorId?: string | null;
    accountantId?: string | null;
    governorate?: string;
    territory?: string;
    fullName?: string;
    username?: string;
    phone?: string;
    email?: string;
    newPassword?: string;
  }
): Promise<UserProfile> {
  const data = await apiFetch<{ user: Record<string, unknown> }>(
    `/api/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }
  );
  return normalizeServerUser(data.user);
}

export async function deleteAdminUser(userId: string): Promise<void> {
  await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function fetchSupervisorTeam(): Promise<UserProfile[]> {
  const data = await apiFetch<{ team: Record<string, unknown>[] }>('/api/supervisor/team');
  return (data.team || []).map(normalizeServerUser);
}

export async function fetchClients(scope: 'role' | 'mine' = 'role'): Promise<ClientRecord[]> {
  const data = await apiFetch<{ clients: ClientRecord[] }>(`/api/clients?scope=${scope}`);
  return data.clients || [];
}

export async function syncClientRecord(payload: {
  id: string;
  accountCode?: string;
  clientName: string;
  clientType: string;
  clientTypeCustom?: string;
  clientPhone: string;
  governorate: string;
  area: string;
  debtBalanceUsd?: number;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  createdAt?: string;
}): Promise<ClientRecord> {
  const data = await apiFetch<{ client: ClientRecord }>('/api/clients/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.client;
}

export async function updateClientRecord(
  clientId: string,
  updates: {
    accountCode?: string;
    clientName: string;
    clientType: string;
    clientTypeCustom?: string;
    clientPhone?: string;
    governorate?: string;
    area?: string;
    debtBalanceUsd?: number;
  }
): Promise<ClientRecord> {
  const data = await apiFetch<{ client: ClientRecord }>(
    `/api/clients/${encodeURIComponent(clientId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }
  );
  return data.client;
}

export async function deleteClientRecord(clientId: string): Promise<void> {
  await apiFetch(`/api/clients/${encodeURIComponent(clientId)}`, {
    method: 'DELETE',
  });
}

export async function downloadClientsExcelTemplate(): Promise<void> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'akbaytara-spa');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch('/api/admin/clients/template', {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new ApiError(res.status, 'تعذر تحميل قالب الإكسيل من الخادم.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'akbaytara_clients_template.xlsx';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface AutoCreatedExcelUser {
  id: string;
  role: UserProfile['role'];
  fullName: string;
  username: string;
  tempPassword: string;
}

export interface ExcelImportResult {
  createdCount: number;
  updatedCount: number;
  unchangedCount?: number;
  skippedCount: number;
  unlinkedRepRowsCount?: number;
  unlinkedRepNames?: string[];
  autoCreatedUsers?: AutoCreatedExcelUser[];
  warnings: string[];
}

export async function importClientsExcel(
  file: File,
  defaultPassword?: string
): Promise<ExcelImportResult> {
  if (file.size > 5 * 1024 * 1024) {
    throw new ApiError(400, 'حجم ملف الإكسيل يجب ألا يتجاوز ٥ ميغابايت.');
  }
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الإكسيل.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

  return apiFetch('/api/admin/clients/import', {
    method: 'POST',
    body: JSON.stringify({
      fileName: file.name,
      base64,
      ...(defaultPassword && defaultPassword.trim() ? { defaultPassword: defaultPassword.trim() } : {}),
    }),
  });
}

export async function linkUnlinkedClientsRep(
  fromRepName: string,
  toRepId: string
): Promise<{ updatedCount: number; repName: string }> {
  return apiFetch('/api/admin/clients/link-rep', {
    method: 'POST',
    body: JSON.stringify({ fromRepName, toRepId }),
  });
}

export async function updateMyProfile(payload: {
  fullName: string;
  username: string;
  phone: string;
  email: string;
  governorate: string;
  territory: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<UserProfile> {
  const data = await apiFetch<{ user: Record<string, unknown> }>('/api/auth/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return normalizeServerUser(data.user);
}

export async function updateAdminProfile(payload: {
  fullName: string;
  username: string;
  phone: string;
  email: string;
  governorate: string;
  territory: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<UserProfile> {
  return updateMyProfile(payload);
}
