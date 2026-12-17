import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import ExcelJS from 'exceljs';
import { cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

type UserRole = 'admin' | 'supervisor' | 'accountant' | 'rep';
type AccountStatus = 'pending' | 'active' | 'rejected' | 'suspended';
type ReportCategory = 'visit' | 'personal_stop';
type VisitOutcomeType = 'with_financial' | 'without_financial' | '';
type NoFinancialReason = 'client_present_no_financial' | 'client_absent' | 'shop_closed';

interface UserDoc {
  id: string;
  username: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  email: string;
  governorate: string;
  territory: string;
  role: UserRole;
  status: AccountStatus;
  supervisorId: string | null;
  accountantId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface NotificationDoc {
  id: string;
  user_id: string;
  title: string;
  body: string;
  type: string;
  report_id?: string;
  is_read: number;
  created_at: string;
}

interface ClientDoc {
  id: string;
  accountCode: string;
  repId: string;
  repName: string;
  supervisorId: string | null;
  accountantId: string | null;
  clientName: string;
  clientType: 'doctor' | 'breeder' | 'pharmacy' | 'other';
  clientTypeCustom?: string;
  clientPhone: string;
  governorate: string;
  area: string;
  debtBalanceUsd: number;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  createdAt: string;
  updatedAt: string;
}

interface JourneyMediaRefDoc {
  mediaId: string;
  kind: 'voice' | 'photo' | 'video';
  mimeType: string;
  durationSec: number;
  caption: string;
  sizeKb: number;
}

interface JourneyGpsPointDoc {
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  timestampIso: string;
}

interface JourneyEventDoc {
  id: string;
  type: 'idle_stop' | 'active_movement' | 'marketing_task' | 'service' | 'personal_movement';
  timestampIso: string;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  notes?: string;
  clientId?: string;
  clientAccountCode?: string;
  clientName?: string;
  clientType?: string;
  clientTypeCustom?: string;
  clientPhone?: string;
  governorate?: string;
  area?: string;
  transactions?: {
    type: 'cash_sale' | 'credit_sale' | 'cash_receipt';
    amount: number;
    currency: 'SYP' | 'USD';
  }[];
  serviceType?: 'transfer' | 'conversion' | 'maintenance' | 'other';
  serviceTypeCustom?: string;
  voiceMedia: JourneyMediaRefDoc | null;
  photoMedia: JourneyMediaRefDoc[];
  videoMedia: JourneyMediaRefDoc | null;
}

interface JourneyDoc {
  id: string;
  tripCode: string;
  repId: string;
  repName: string;
  supervisorId: string | null;
  accountantId: string | null;
  governorate: string;
  startedAtIso: string;
  endedAtIso: string;
  startPoint: JourneyGpsPointDoc;
  startVoiceMedia: JourneyMediaRefDoc | null;
  endPoint: JourneyGpsPointDoc | null;
  endVoiceMedia: JourneyMediaRefDoc | null;
  events: JourneyEventDoc[];
  eventCount: number;
  audioCount: number;
  photoCount: number;
  videoCount: number;
  gpsCount: number;
  reviewStatus: 'pending' | 'approved' | 'follow_up';
  supervisorNotes: string;
  reviewedBy: string;
  reviewedAtIso: string;
  editApprovalStatus?: 'none' | 'requested' | 'approved' | 'rejected';
  editRequestNote?: string;
  editRequestedAtIso?: string;
  editApprovedBy?: string;
  editApprovedAtIso?: string;
  editApprovalNote?: string;
  createdAt: string;
  updatedAt: string;
}

interface VisitReportDoc {
  id: string;
  clientReportId: string;
  clientId?: string;
  repId: string;
  repName: string;
  supervisorId: string | null;
  accountantId: string | null;
  reportCategory?: ReportCategory;
  visitOutcomeType?: VisitOutcomeType;
  noFinancialReasons?: NoFinancialReason[];
  governorate: string;
  area: string;
  clientName: string;
  clientType: string;
  clientPhone: string;
  financialTypes?: ('cash_invoice' | 'credit_invoice' | 'account_invoice')[];
  invoiceAmount?: number;
  invoiceCurrency?: 'SYP' | 'USD';
  hasVoiceNote?: boolean;
  voiceNoteDurationSec?: number;
  voiceNoteCategory?: 'technical' | 'financial' | 'both' | '';
  visitPurpose: string;
  products: string[];
  stockAvailability: string;
  orderValueSyp: number;
  notes: string;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  photoCount: number;
  visitedAtIso: string;
  reviewStatus: 'pending' | 'approved' | 'follow_up';
  supervisorNotes: string;
  reviewedBy: string;
  reviewedAtIso: string;
  createdAt: string;
  updatedAt: string;
}

interface AuthedRequest extends Request {
  authUser?: UserDoc;
  authToken?: string;
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

const SESSION_COOKIE_NAME = 'akbaytara_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 14; // 14 days

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function hasValidCsrfSignal(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'akbaytara-spa') {
    return true;
  }
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const origin = String(req.headers.origin || '').trim();
  if (host && origin) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

// Cached signing secret for local/ADC fallback; Vercel derives deterministically from server-only service account JSON
let cachedSessionSecret: string | null = null;
let sessionSecretPromise: Promise<string> | null = null;

async function getSessionSecret(db: Firestore): Promise<string> {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;

  const rawSa = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawSa) {
    return crypto
      .createHash('sha256')
      .update(`akbaytara-session-v1:${rawSa}`)
      .digest('hex');
  }

  if (cachedSessionSecret) return cachedSessionSecret;
  if (!sessionSecretPromise) {
    sessionSecretPromise = (async () => {
      const cfgRef = db.collection('_server_config').doc('session_signing');
      const secret = await db.runTransaction(async (tx) => {
        const snap = await tx.get(cfgRef);
        const existing = snap.exists ? String(snap.data()?.secret || '').trim() : '';
        if (existing) return existing;
        const generated = crypto.randomBytes(32).toString('hex');
        tx.set(cfgRef, {
          secret: generated,
          createdAt: new Date().toISOString(),
        });
        return generated;
      });
      cachedSessionSecret = secret;
      return secret;
    })().finally(() => {
      sessionSecretPromise = null;
    });
  }
  return sessionSecretPromise;
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(import.meta.dirname, '..', 'firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf8')) as FirebaseAppletConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  return {};
}

let cachedDb: Firestore | null = null;
let envSyncDone = false;
let envSyncPromise: Promise<void> | null = null;

function getDb(): Firestore {
  if (cachedDb) return cachedDb;

  const appletCfg = loadFirebaseAppletConfig();
  const projectId = (process.env.FIREBASE_PROJECT_ID || appletCfg.projectId || '').trim();
  const databaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    appletCfg.firestoreDatabaseId ||
    ''
  ).trim();

  if (
    !projectId ||
    projectId === 'remixed-project-id' ||
    databaseId === 'remixed-firestore-database-id'
  ) {
    throw new Error('FIREBASE_CONFIG_MISSING');
  }

  const rawSa = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.K_SERVICE || process.env.CLOUD_RUN_JOB);

  if (process.env.VERCEL === '1' && !rawSa && !hasAdc) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_MISSING');
  }

  const appOptions: { projectId: string; credential?: ReturnType<typeof cert> } = { projectId };
  if (rawSa) {
    let parsed: ServiceAccount & { private_key?: string };
    try {
      parsed = JSON.parse(rawSa) as ServiceAccount & { private_key?: string };
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_INVALID');
    }
    if (typeof parsed.private_key === 'string') {
      parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    }
    appOptions.credential = cert(parsed);
  }

  const firebaseApp = getApps().length ? getApp() : initializeApp(appOptions);
  cachedDb =
    databaseId && databaseId !== '(default)'
      ? getFirestore(firebaseApp, databaseId)
      : getFirestore(firebaseApp);

  return cachedDb;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const originalBuf = Buffer.from(originalHex, 'hex');
    if (derivedBuf.length !== originalBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, originalBuf);
  } catch {
    return false;
  }
}

async function signToken(db: Firestore, userId: string): Promise<string> {
  const secret = await getSessionSecret(db);
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      iat: Date.now(),
      exp: Date.now() + 1000 * 60 * 60 * 24 * 14, // 14 days
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

async function verifyToken(db: Firestore, token: string): Promise<{ sub: string } | null> {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;

  const secret = await getSessionSecret(db);
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return { sub: parsed.sub };
  } catch {
    return null;
  }
}

function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function isValidUsername(username: string): boolean {
  return /^[a-z0-9._\u0600-\u06ff-]{3,40}$/.test(username);
}

function toIsoString(val: unknown, fallback: string): string {
  if (typeof val === 'string' && val) return val;
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

function normalizeUserDoc(docId: string, raw: Record<string, unknown> | undefined): UserDoc {
  const data = raw || {};
  const rawRole = data.role;
  const role: UserRole =
    rawRole === 'admin' ||
    rawRole === 'supervisor' ||
    rawRole === 'accountant' ||
    rawRole === 'rep'
      ? rawRole
      : 'rep';
  const rawStatus = data.status;
  const status: AccountStatus =
    rawStatus === 'pending' ||
    rawStatus === 'active' ||
    rawStatus === 'rejected' ||
    rawStatus === 'suspended'
      ? rawStatus
      : data.isActive === true
      ? 'active'
      : 'pending';
  const now = new Date().toISOString();
  const email = typeof data.email === 'string' ? data.email : '';
  const fallbackUsername = email.includes('@') ? email.split('@')[0] : docId;
  return {
    id: docId,
    username: String(data.username || fallbackUsername),
    passwordHash: String(data.passwordHash || ''),
    fullName: String(data.fullName || 'مستخدم'),
    phone: String(data.phone || ''),
    email,
    governorate: String(data.governorate || 'دمشق'),
    territory: String(data.territory || ''),
    role,
    status,
    supervisorId:
      typeof data.supervisorId === 'string' && data.supervisorId ? data.supervisorId : null,
    accountantId:
      typeof data.accountantId === 'string' && data.accountantId ? data.accountantId : null,
    createdAt: toIsoString(data.createdAt, now),
    updatedAt: toIsoString(data.updatedAt, now),
  };
}

async function resolveUserName(
  db: Firestore,
  userId: string | null,
  nameCache?: Map<string, string>
): Promise<string> {
  if (!userId) return '';
  if (nameCache && nameCache.has(userId)) {
    return nameCache.get(userId) || '';
  }
  const snap = await db.collection('users').doc(userId).get();
  const rawName = snap.exists ? String(snap.data()?.fullName || '') : '';
  const name = rawName.includes('[object') ? '' : rawName;
  if (nameCache) nameCache.set(userId, name);
  return name;
}

async function hydrateUser(
  db: Firestore,
  user: UserDoc,
  staffNameCache?: Map<string, string>,
  unreadOverride?: number
) {
  const [supervisorName, accountantName] = await Promise.all([
    resolveUserName(db, user.supervisorId, staffNameCache),
    resolveUserName(db, user.accountantId, staffNameCache),
  ]);

  let unreadNotifications = unreadOverride;
  if (unreadNotifications === undefined) {
    const ntfSnap = await db
      .collection('notifications')
      .where('user_id', '==', user.id)
      .get();
    unreadNotifications = ntfSnap.docs.filter((d) => Number(d.data()?.is_read || 0) === 0).length;
  }

  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    phone: user.phone,
    email: user.email,
    governorate: user.governorate,
    territory: user.territory,
    role: user.role,
    status: user.status,
    supervisorId: user.supervisorId || null,
    supervisorName,
    accountantId: user.accountantId || null,
    accountantName,
    unreadNotifications,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function addNotification(
  db: Firestore,
  userId: string,
  title: string,
  body: string,
  type: string,
  reportId?: string
) {
  const id = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const docData: NotificationDoc = {
    id,
    user_id: userId,
    title: title.slice(0, 140),
    body: body.slice(0, 500),
    type,
    ...(reportId ? { report_id: reportId.slice(0, 128) } : {}),
    is_read: 0,
    created_at: new Date().toISOString(),
  };
  await db.collection('notifications').doc(id).set(docData);
}

async function ensureEnvAdminSynced(db: Firestore): Promise<void> {
  if (envSyncDone) return;
  if (envSyncPromise) {
    await envSyncPromise;
    return;
  }

  envSyncPromise = (async () => {
    const envPass = (process.env.ADMIN_PASSWORD || '').trim();
    if (!envPass) {
      envSyncDone = true;
      return;
    }

    const envUser = normalizeUsername(process.env.ADMIN_USERNAME || 'admin');
    const existingSnap = await db
      .collection('users')
      .where('username', '==', envUser)
      .limit(1)
      .get();

    const now = new Date().toISOString();
    const passwordHash = hashPassword(envPass);

    if (existingSnap.empty) {
      const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const adminDoc: UserDoc = {
        id,
        username: envUser,
        passwordHash,
        fullName: 'مدير النظام',
        phone: '',
        email: '',
        governorate: 'دمشق',
        territory: 'الإدارة العامة',
        role: 'admin',
        status: 'active',
        supervisorId: null,
        accountantId: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.collection('users').doc(id).set(adminDoc);
    } else {
      const existingDoc = existingSnap.docs[0];
      const existingData = existingDoc.data() as UserDoc;
      if (existingData.role === 'admin') {
        await existingDoc.ref.update({
          passwordHash,
          status: 'active',
          updatedAt: now,
        });
      }
    }
    envSyncDone = true;
  })().finally(() => {
    envSyncPromise = null;
  });

  await envSyncPromise;
}

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

const requireAuth = asyncHandler(async (req: AuthedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization || '';
  let token = '';
  let usedCookieAuth = false;

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      usedCookieAuth = true;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة.' });
    return;
  }

  if (usedCookieAuth && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !hasValidCsrfSignal(req)) {
    res.status(403).json({ error: 'طلب غير مصرح به.' });
    return;
  }

  const db = getDb();
  const decoded = await verifyToken(db, token);
  if (!decoded) {
    if (usedCookieAuth) clearSessionCookie(req, res);
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.' });
    return;
  }
  const snap = await db.collection('users').doc(decoded.sub).get();
  if (!snap.exists) {
    if (usedCookieAuth) clearSessionCookie(req, res);
    res.status(401).json({ error: 'الحساب غير موجود.' });
    return;
  }
  req.authUser = normalizeUserDoc(snap.id, snap.data() as Record<string, unknown>);
  req.authToken = token;
  next();
});

function requireActive(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    res.status(401).json({ error: 'غير مصرح.' });
    return;
  }
  if (req.authUser.status !== 'active') {
    res.status(403).json({ error: 'حسابك غير مفعّل بعد. يرجى انتظار موافقة مدير النظام.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'admin' || req.authUser.status !== 'active') {
    res.status(403).json({ error: 'هذه الصلاحية مخصصة لمدير النظام فقط.' });
    return;
  }
  next();
}

const app = express();
app.use(express.json({ limit: '6mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, storage: 'firestore' });
});

app.get(
  '/api/auth/bootstrap-status',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    await ensureEnvAdminSynced(db);
    const adminSnap = await db
      .collection('users')
      .where('role', '==', 'admin')
      .limit(1)
      .get();
    const envAdminConfigured = Boolean((process.env.ADMIN_PASSWORD || '').trim());
    res.json({
      adminExists: !adminSnap.empty,
      envAdminConfigured,
    });
  })
);

app.post(
  '/api/auth/bootstrap-admin',
  asyncHandler(async (req, res) => {
    const db = getDb();
    await ensureEnvAdminSynced(db);
    const envAdminConfigured = Boolean((process.env.ADMIN_PASSWORD || '').trim());
    if (envAdminConfigured) {
      res.status(403).json({ error: 'تم إعداد حساب مدير النظام مسبقاً.' });
      return;
    }

    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const username = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 30) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 150) : '';

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'يرجى كتابة الاسم الكامل بشكل صحيح.' });
      return;
    }
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون ٣ إلى ٤٠ حرفاً بدون مسافات.',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون ٦ أحرف على الأقل.' });
      return;
    }

    const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const now = new Date().toISOString();
    const newAdmin: UserDoc = {
      id,
      username,
      passwordHash: hashPassword(password),
      fullName,
      phone,
      email,
      governorate: 'دمشق',
      territory: 'الإدارة العامة',
      role: 'admin',
      status: 'active',
      supervisorId: null,
      accountantId: null,
      createdAt: now,
      updatedAt: now,
    };

    const outcome = await db.runTransaction(async (tx) => {
      const existingAdmins = await tx.get(
        db.collection('users').where('role', '==', 'admin').limit(1)
      );
      if (!existingAdmins.empty) {
        return { errorStatus: 403, error: 'تم إعداد حساب مدير النظام مسبقاً.' };
      }
      const dupUsername = await tx.get(
        db.collection('users').where('username', '==', username).limit(1)
      );
      if (!dupUsername.empty) {
        return { errorStatus: 409, error: 'اسم المستخدم مستخدم مسبقاً.' };
      }
      tx.set(db.collection('users').doc(id), newAdmin);
      return { ok: true };
    });

    if ('error' in outcome && outcome.error) {
      res.status(outcome.errorStatus).json({ error: outcome.error });
      return;
    }

    const token = await signToken(db, id);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: await hydrateUser(db, newAdmin, undefined, 0),
    });
  })
);

app.post(
  '/api/auth/register',
  asyncHandler(async (req, res) => {
    const db = getDb();
    await ensureEnvAdminSynced(db);

    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const username = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 30) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 150) : '';
    const governorate =
      typeof req.body?.governorate === 'string' && req.body.governorate.trim()
        ? req.body.governorate.trim().slice(0, 40)
        : 'دمشق';
    const territory =
      typeof req.body?.territory === 'string' ? req.body.territory.trim().slice(0, 100) : '';
    const requestedRole: UserRole =
      req.body?.role === 'supervisor'
        ? 'supervisor'
        : req.body?.role === 'accountant'
        ? 'accountant'
        : 'rep';

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'يرجى إدخال الاسم الكامل (حرفان على الأقل).' });
      return;
    }
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون بين ٣ و٤٠ حرفاً (أحرف أو أرقام أو . _ - بدون مسافات).',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تتكون من ٦ أحرف على الأقل.' });
      return;
    }

    const prefix =
      requestedRole === 'supervisor' ? 'sup' : requestedRole === 'accountant' ? 'acc' : 'rep';
    const id = `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const now = new Date().toISOString();

    const newUser: UserDoc = {
      id,
      username,
      passwordHash: hashPassword(password),
      fullName,
      phone,
      email,
      governorate,
      territory,
      role: requestedRole,
      status: 'pending',
      supervisorId: null,
      accountantId: null,
      createdAt: now,
      updatedAt: now,
    };

    const created = await db.runTransaction(async (tx) => {
      const dupSnap = await tx.get(
        db.collection('users').where('username', '==', username).limit(1)
      );
      if (!dupSnap.empty) {
        return false;
      }
      tx.set(db.collection('users').doc(id), newUser);
      return true;
    });

    if (!created) {
      res.status(409).json({ error: 'اسم المستخدم مسجّل مسبقاً، اختر اسماً آخر.' });
      return;
    }

    // Notify active System Admin(s) of new registration request
    const adminsSnap = await db.collection('users').where('role', '==', 'admin').get();
    const roleLabel =
      requestedRole === 'supervisor'
        ? 'مشرف مندوبين'
        : requestedRole === 'accountant'
        ? 'محاسب'
        : 'مندوب ميداني';
    for (const admDoc of adminsSnap.docs) {
      const adm = normalizeUserDoc(admDoc.id, admDoc.data() as Record<string, unknown>);
      if (adm.status === 'active') {
        await addNotification(
          db,
          adm.id,
          `طلب انضمام جديد (${roleLabel})`,
          `قدّم ${fullName} (@${username}) من محافظة ${governorate} طلباً لتفعيل حساب ${roleLabel}.`,
          'registration_request'
        );
      }
    }

    const token = await signToken(db, id);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: await hydrateUser(db, newUser, undefined, 0),
    });
  })
);

app.post(
  '/api/auth/login',
  asyncHandler(async (req, res) => {
    const db = getDb();
    await ensureEnvAdminSynced(db);

    const username = normalizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
      return;
    }

    const snap = await db
      .collection('users')
      .where('username', '==', username)
      .limit(1)
      .get();
    const user = snap.empty
      ? undefined
      : normalizeUserDoc(snap.docs[0].id, snap.docs[0].data() as Record<string, unknown>);

    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
      return;
    }

    const token = await signToken(db, user.id);
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: await hydrateUser(db, user),
    });
  })
);

app.post('/api/auth/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME] && !hasValidCsrfSignal(req)) {
    res.status(403).json({ error: 'طلب غير مصرح به.' });
    return;
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get(
  '/api/auth/me',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const freshToken = await signToken(db, req.authUser!.id);
    setSessionCookie(req, res, freshToken);
    res.json({
      token: freshToken,
      user: await hydrateUser(db, req.authUser!),
    });
  })
);

app.patch(
  '/api/auth/me',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const me = req.authUser!;
    const fullName =
      typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : me.fullName;
    const username =
      req.body?.username !== undefined ? normalizeUsername(req.body.username) : me.username;
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 30) : me.phone;
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 150) : me.email;
    const governorate =
      typeof req.body?.governorate === 'string' && req.body.governorate.trim()
        ? req.body.governorate.trim().slice(0, 40)
        : me.governorate;
    const territory =
      typeof req.body?.territory === 'string'
        ? req.body.territory.trim().slice(0, 100)
        : me.territory;

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'يرجى إدخال الاسم الكامل (حرفان على الأقل).' });
      return;
    }
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون بين ٣ و٤٠ حرفاً بدون مسافات.',
      });
      return;
    }

    if (username !== me.username) {
      const dupSnap = await db.collection('users').where('username', '==', username).get();
      const dupOther = dupSnap.docs.find((d) => d.id !== me.id);
      if (dupOther) {
        res.status(409).json({ error: 'اسم المستخدم مستخدم من قبل حساب آخر.' });
        return;
      }
    }

    let nextPasswordHash = me.passwordHash;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

    if (newPassword) {
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون ٦ أحرف على الأقل.' });
        return;
      }
      if (!currentPassword || !verifyPassword(currentPassword, me.passwordHash)) {
        res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
        return;
      }
      nextPasswordHash = hashPassword(newPassword);
    }

    const now = new Date().toISOString();
    const updatedFields = {
      fullName,
      username,
      passwordHash: nextPasswordHash,
      phone,
      email,
      governorate,
      territory,
      updatedAt: now,
    };

    await db.collection('users').doc(me.id).update(updatedFields);

    if (fullName !== me.fullName && me.role === 'rep') {
      const [cSnap, jSnap, rSnap] = await Promise.all([
        db.collection('clients').where('repId', '==', me.id).get(),
        db.collection('journeys').where('repId', '==', me.id).get(),
        db.collection('visit_reports').where('repId', '==', me.id).get(),
      ]);
      const docsToSync = [...cSnap.docs, ...jSnap.docs, ...rSnap.docs];
      let b = db.batch();
      let ops = 0;
      for (const d of docsToSync) {
        b.update(d.ref, { repName: fullName, updatedAt: now });
        ops += 1;
        if (ops >= 400) {
          await b.commit();
          b = db.batch();
          ops = 0;
        }
      }
      if (ops > 0) await b.commit();
    }

    const updatedUser: UserDoc = { ...me, ...updatedFields };
    res.json({ user: await hydrateUser(db, updatedUser) });
  })
);

app.get(
  '/api/notifications',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const snap = await db
      .collection('notifications')
      .where('user_id', '==', req.authUser!.id)
      .get();
    const rows = snap.docs
      .map((d) => d.data() as NotificationDoc)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 30);
    res.json({ notifications: rows });
  })
);

app.post(
  '/api/notifications/read-all',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const snap = await db
      .collection('notifications')
      .where('user_id', '==', req.authUser!.id)
      .get();
    const batch = db.batch();
    let hasWrites = false;
    for (const d of snap.docs) {
      if (Number(d.data()?.is_read || 0) === 0) {
        batch.update(d.ref, { is_read: 1 });
        hasWrites = true;
      }
    }
    if (hasWrites) {
      await batch.commit();
    }
    res.json({ ok: true });
  })
);

app.post(
  '/api/notifications/:id/read',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const ntfId = String(req.params.id || '').trim();
    if (!ntfId) {
      res.status(400).json({ error: 'معرف الإشعار غير صالح.' });
      return;
    }
    const ref = db.collection('notifications').doc(ntfId);
    const snap = await ref.get();
    if (!snap.exists) {
      res.json({ ok: true });
      return;
    }
    if (String(snap.data()?.user_id || '') !== req.authUser!.id) {
      res.status(403).json({ error: 'غير مصرح.' });
      return;
    }
    await ref.update({ is_read: 1 });
    res.json({ ok: true });
  })
);

// --- Admin Endpoints ---
app.get(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const [usersSnap, reportsSnap, journeysSnap, clientsSnap] = await Promise.all([
      db.collection('users').get(),
      db.collection('visit_reports').get(),
      db.collection('journeys').get(),
      db.collection('clients').get(),
    ]);

    const allUsers = usersSnap.docs.map((d) =>
      normalizeUserDoc(d.id, d.data() as Record<string, unknown>)
    );
    const staffNameMap = new Map<string, string>();
    for (const u of allUsers) {
      staffNameMap.set(u.id, u.fullName);
    }

    const reportCounts = new Map<string, number>();
    const countedIds = new Set<string>();
    for (const jDoc of journeysSnap.docs) {
      countedIds.add(jDoc.id);
      const repId = String(jDoc.data()?.repId || '');
      if (repId) {
        reportCounts.set(repId, (reportCounts.get(repId) || 0) + 1);
      }
    }
    for (const rDoc of reportsSnap.docs) {
      if (countedIds.has(rDoc.id)) continue;
      const repId = String(rDoc.data()?.repId || '');
      if (repId) {
        reportCounts.set(repId, (reportCounts.get(repId) || 0) + 1);
      }
    }

    const clientCounts = new Map<string, number>();
    for (const cDoc of clientsSnap.docs) {
      const repId = String(cDoc.data()?.repId || '');
      if (repId) {
        clientCounts.set(repId, (clientCounts.get(repId) || 0) + 1);
      }
    }

    const statusOrder: Record<AccountStatus, number> = {
      pending: 0,
      active: 1,
      suspended: 2,
      rejected: 3,
    };

    allUsers.sort((a, b) => {
      const diff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
      if (diff !== 0) return diff;
      return b.createdAt.localeCompare(a.createdAt);
    });

    const users = allUsers.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      phone: u.phone,
      email: u.email,
      governorate: u.governorate,
      territory: u.territory,
      role: u.role,
      status: u.status,
      supervisorId: u.supervisorId || null,
      supervisorName:
        u.supervisorId && !(staffNameMap.get(u.supervisorId) || '').includes('[object')
          ? staffNameMap.get(u.supervisorId) || ''
          : '',
      accountantId: u.accountantId || null,
      accountantName:
        u.accountantId && !(staffNameMap.get(u.accountantId) || '').includes('[object')
          ? staffNameMap.get(u.accountantId) || ''
          : '',
      unreadNotifications: 0,
      reportCount: reportCounts.get(u.id) || 0,
      clientCount: clientCounts.get(u.id) || 0,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    }));

    res.json({ users });
  })
);

app.patch(
  '/api/admin/profile',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const me = req.authUser!;
    const fullName =
      typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : me.fullName;
    const username =
      req.body?.username !== undefined ? normalizeUsername(req.body.username) : me.username;
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 30) : me.phone;
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 150) : me.email;
    const governorate =
      typeof req.body?.governorate === 'string' && req.body.governorate.trim()
        ? req.body.governorate.trim().slice(0, 40)
        : me.governorate;
    const territory =
      typeof req.body?.territory === 'string'
        ? req.body.territory.trim().slice(0, 100)
        : me.territory;

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({ error: 'يرجى إدخال الاسم الكامل (حرفان على الأقل).' });
      return;
    }
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون بين ٣ و٤٠ حرفاً بدون مسافات.',
      });
      return;
    }

    if (username !== me.username) {
      const dupSnap = await db.collection('users').where('username', '==', username).get();
      const dupOther = dupSnap.docs.find((d) => d.id !== me.id);
      if (dupOther) {
        res.status(409).json({ error: 'اسم المستخدم مستخدم من قبل حساب آخر.' });
        return;
      }
    }

    let nextPasswordHash = me.passwordHash;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

    if (newPassword) {
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون ٦ أحرف على الأقل.' });
        return;
      }
      if (!currentPassword || !verifyPassword(currentPassword, me.passwordHash)) {
        res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
        return;
      }
      nextPasswordHash = hashPassword(newPassword);
    }

    const now = new Date().toISOString();
    const updatedFields = {
      fullName,
      username,
      passwordHash: nextPasswordHash,
      phone,
      email,
      governorate,
      territory,
      updatedAt: now,
    };

    await db.collection('users').doc(me.id).update(updatedFields);
    const updatedUser: UserDoc = { ...me, ...updatedFields };
    res.json({ user: await hydrateUser(db, updatedUser) });
  })
);

app.patch(
  '/api/admin/users/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const targetId = String(req.params.id || '').trim();
    const targetRef = db.collection('users').doc(targetId);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) {
      res.status(404).json({ error: 'الحساب المطلوب غير موجود.' });
      return;
    }
    const target = normalizeUserDoc(targetSnap.id, targetSnap.data() as Record<string, unknown>);

    const nextStatus: AccountStatus = ['pending', 'active', 'rejected', 'suspended'].includes(
      req.body?.status
    )
      ? req.body.status
      : target.status;

    const nextRole: UserRole =
      target.role === 'admin'
        ? 'admin'
        : req.body?.role === 'supervisor' ||
          req.body?.role === 'accountant' ||
          req.body?.role === 'rep'
        ? req.body.role
        : target.role;

    const nextGov =
      typeof req.body?.governorate === 'string' && req.body.governorate.trim()
        ? req.body.governorate.trim().slice(0, 40)
        : target.governorate || 'دمشق';
    const nextTerritory =
      typeof req.body?.territory === 'string'
        ? req.body.territory.trim().slice(0, 100)
        : target.territory || '';
    const nextFullName =
      typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2
        ? req.body.fullName.trim().slice(0, 100)
        : target.fullName || 'مستخدم';
    const nextPhone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 30) : target.phone || '';
    const nextEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 150) : target.email || '';

    const nextUsername =
      req.body?.username !== undefined ? normalizeUsername(req.body.username) : target.username;
    if (!isValidUsername(nextUsername)) {
      res.status(400).json({
        error: 'اسم المستخدم يجب أن يكون بين ٣ و٤٠ حرفاً بدون مسافات.',
      });
      return;
    }
    if (nextUsername !== target.username) {
      const dupSnap = await db.collection('users').where('username', '==', nextUsername).get();
      const dupOther = dupSnap.docs.find((d) => d.id !== target.id);
      if (dupOther) {
        res.status(409).json({ error: 'اسم المستخدم مستخدم من قبل حساب آخر.' });
        return;
      }
    }

    let nextPasswordHash = target.passwordHash;
    const rawNewPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    let passwordWasReset = false;
    if (rawNewPassword) {
      if (rawNewPassword.length < 6 || rawNewPassword.length > 128) {
        res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون ٦ أحرف على الأقل.' });
        return;
      }
      nextPasswordHash = hashPassword(rawNewPassword);
      passwordWasReset = true;
    }

    let nextSupervisorId: string | null = target.supervisorId || null;
    let assignedSupName = '';
    if (nextRole !== 'rep') {
      nextSupervisorId = null;
    } else if (req.body?.supervisorId !== undefined) {
      const rawSup = req.body.supervisorId;
      if (!rawSup) {
        nextSupervisorId = null;
      } else {
        const supSnap = await db.collection('users').doc(String(rawSup)).get();
        const supData = supSnap.exists
          ? normalizeUserDoc(supSnap.id, supSnap.data() as Record<string, unknown>)
          : undefined;
        if (!supData || supData.role !== 'supervisor') {
          res.status(400).json({ error: 'المشرف المحدد غير صالح.' });
          return;
        }
        nextSupervisorId = supData.id;
        assignedSupName = supData.fullName;
      }
    }

    let nextAccountantId: string | null = target.accountantId || null;
    let assignedAccName = '';
    if (nextRole !== 'rep') {
      nextAccountantId = null;
    } else if (req.body?.accountantId !== undefined) {
      const rawAcc = req.body.accountantId;
      if (!rawAcc) {
        nextAccountantId = null;
      } else {
        const accSnap = await db.collection('users').doc(String(rawAcc)).get();
        const accData = accSnap.exists
          ? normalizeUserDoc(accSnap.id, accSnap.data() as Record<string, unknown>)
          : undefined;
        if (!accData || accData.role !== 'accountant') {
          res.status(400).json({ error: 'المحاسب المحدد غير صالح.' });
          return;
        }
        nextAccountantId = accData.id;
        assignedAccName = accData.fullName;
      }
    }

    const now = new Date().toISOString();
    const updates = {
      id: target.id,
      username: nextUsername,
      passwordHash: nextPasswordHash,
      fullName: nextFullName,
      phone: nextPhone,
      email: nextEmail,
      governorate: nextGov,
      territory: nextTerritory,
      role: nextRole,
      status: nextStatus,
      supervisorId: nextSupervisorId,
      accountantId: nextAccountantId,
      updatedAt: now,
    };

    await targetRef.update(updates);

    // If rep's supervisor, accountant, or fullName changed, sync across their reports, journeys, and clients
    const supChanged = nextRole === 'rep' && nextSupervisorId !== (target.supervisorId || null);
    const accChanged = nextRole === 'rep' && nextAccountantId !== (target.accountantId || null);
    const nameChanged = nextRole === 'rep' && nextFullName !== target.fullName;
    if (supChanged || accChanged || nameChanged) {
      const [repReportsSnap, repJourneysSnap, repClientsSnap] = await Promise.all([
        db.collection('visit_reports').where('repId', '==', target.id).get(),
        db.collection('journeys').where('repId', '==', target.id).get(),
        db.collection('clients').where('repId', '==', target.id).get(),
      ]);

      const patchDocs = [...repReportsSnap.docs, ...repJourneysSnap.docs, ...repClientsSnap.docs];
      let batch = db.batch();
      let batchOps = 0;
      for (const docItem of patchDocs) {
        const patch: Record<string, unknown> = {};
        if (supChanged && (docItem.data()?.supervisorId || null) !== nextSupervisorId) {
          patch.supervisorId = nextSupervisorId;
        }
        if (accChanged && (docItem.data()?.accountantId || null) !== nextAccountantId) {
          patch.accountantId = nextAccountantId;
        }
        if (nameChanged) {
          patch.repName = nextFullName;
        }
        if (Object.keys(patch).length > 0) {
          patch.updatedAt = now;
          batch.update(docItem.ref, patch);
          batchOps += 1;
          if (batchOps >= 400) {
            await batch.commit();
            batch = db.batch();
            batchOps = 0;
          }
        }
      }
      if (batchOps > 0) {
        await batch.commit();
      }
    }

    // Auto-link any previously imported unlinked clients whose Excel repName matches this rep
    if (nextRole === 'rep' && nextStatus === 'active') {
      const unlinkedSnap = await db.collection('clients').where('repId', '==', '').get();
      if (!unlinkedSnap.empty) {
        const updatedRepDoc: UserDoc = {
          ...target,
          username: nextUsername,
          fullName: nextFullName,
          role: nextRole,
          status: nextStatus,
          supervisorId: nextSupervisorId,
          accountantId: nextAccountantId,
        };
        let linkBatch = db.batch();
        let linkOps = 0;
        for (const cDoc of unlinkedSnap.docs) {
          const cData = cDoc.data() as Record<string, unknown>;
          const rawRepName = String(cData.repName || '');
          if (rawRepName && smartMatchStaffUser(rawRepName, [updatedRepDoc])) {
            linkBatch.update(cDoc.ref, {
              repId: target.id,
              repName: nextFullName,
              supervisorId: cData.supervisorId || nextSupervisorId,
              accountantId: cData.accountantId || nextAccountantId,
              updatedAt: now,
            });
            linkOps += 1;
            if (linkOps >= 400) {
              await linkBatch.commit();
              linkBatch = db.batch();
              linkOps = 0;
            }
          }
        }
        if (linkOps > 0) {
          await linkBatch.commit();
        }
      }
    }

    if (nextSupervisorId && !assignedSupName) {
      const supSnap = await db.collection('users').doc(nextSupervisorId).get();
      assignedSupName = supSnap.exists ? String(supSnap.data()?.fullName || '') : '';
    }
    if (nextAccountantId && !assignedAccName) {
      const accSnap = await db.collection('users').doc(nextAccountantId).get();
      assignedAccName = accSnap.exists ? String(accSnap.data()?.fullName || '') : '';
    }

    if (target.status !== 'active' && nextStatus === 'active') {
      const parts: string[] = [];
      if (assignedSupName) parts.push(`تم ربطك بالمشرف: ${assignedSupName}`);
      if (assignedAccName) parts.push(`والمحاسب: ${assignedAccName}`);
      const extra = parts.length > 0 ? ` (${parts.join(' ')})` : '';
      await addNotification(
        db,
        target.id,
        'تم تفعيل حسابك بنجاح',
        `وافق مدير النظام على تفعيل حسابك في أكبيطرة الميداني${extra}. يمكنك الآن استخدام التطبيق بالكامل.`,
        'account_approved'
      );
    } else if (target.status !== 'rejected' && nextStatus === 'rejected') {
      await addNotification(
        db,
        target.id,
        'تعذر قبول طلب التفعيل',
        'لم يتم قبول طلب إنشاء الحساب حالياً من قبل مدير النظام. يرجى مراجعة الإدارة.',
        'account_rejected'
      );
    } else {
      if (supChanged && nextSupervisorId && assignedSupName) {
        await addNotification(
          db,
          target.id,
          'تم تعيين المشرف المسؤول',
          `تم ربط حسابك بالمشرف: ${assignedSupName}. ستصل تقاريرك إليه مباشرة.`,
          'supervisor_assigned'
        );
      }
      if (accChanged && nextAccountantId && assignedAccName) {
        await addNotification(
          db,
          target.id,
          'تم تعيين المحاسب المسؤول',
          `تم ربط حسابك بالمحاسب: ${assignedAccName}. ستصل تقاريرك إليه مباشرة.`,
          'accountant_assigned'
        );
      }
      if (
        (nextUsername !== target.username || passwordWasReset || nameChanged) &&
        target.id !== req.authUser!.id
      ) {
        await addNotification(
          db,
          target.id,
          'تم تحديث بيانات حسابك',
          `قام مدير النظام بتحديث معلومات حسابك${nextUsername !== target.username ? ` (اسم المستخدم: @${nextUsername})` : ''}${passwordWasReset ? ' وتعيين كلمة مرور جديدة' : ''}.`,
          'account_updated'
        );
      }
    }

    const updatedUser: UserDoc = { ...target, ...updates };
    res.json({ user: await hydrateUser(db, updatedUser) });
  })
);

app.delete(
  '/api/admin/users/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const targetId = String(req.params.id || '').trim();
    if (!targetId || targetId === req.authUser!.id) {
      res.status(400).json({ error: 'لا يمكن حذف حسابك الإداري الحالي.' });
      return;
    }

    const targetRef = db.collection('users').doc(targetId);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) {
      res.status(404).json({ error: 'الحساب غير موجود.' });
      return;
    }
    const target = normalizeUserDoc(targetSnap.id, targetSnap.data() as Record<string, unknown>);
    if (target.role === 'admin') {
      res.status(403).json({ error: 'لا يمكن حذف حساب مدير النظام.' });
      return;
    }

    const now = new Date().toISOString();
    const [ntfSnap, supReps, accReps, supClients, accClients, repClients, supJourneys, accJourneys, supReports, accReports] =
      await Promise.all([
        db.collection('notifications').where('user_id', '==', targetId).get(),
        db.collection('users').where('supervisorId', '==', targetId).get(),
        db.collection('users').where('accountantId', '==', targetId).get(),
        db.collection('clients').where('supervisorId', '==', targetId).get(),
        db.collection('clients').where('accountantId', '==', targetId).get(),
        db.collection('clients').where('repId', '==', targetId).get(),
        db.collection('journeys').where('supervisorId', '==', targetId).get(),
        db.collection('journeys').where('accountantId', '==', targetId).get(),
        db.collection('visit_reports').where('supervisorId', '==', targetId).get(),
        db.collection('visit_reports').where('accountantId', '==', targetId).get(),
      ]);

    let batch = db.batch();
    let ops = 0;
    const commitIfFull = async () => {
      ops += 1;
      if (ops >= 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    };

    for (const d of ntfSnap.docs) {
      batch.delete(d.ref);
      await commitIfFull();
    }
    for (const d of [...supReps.docs, ...supClients.docs, ...supJourneys.docs, ...supReports.docs]) {
      batch.update(d.ref, { supervisorId: null, updatedAt: now });
      await commitIfFull();
    }
    for (const d of [...accReps.docs, ...accClients.docs, ...accJourneys.docs, ...accReports.docs]) {
      batch.update(d.ref, { accountantId: null, updatedAt: now });
      await commitIfFull();
    }
    for (const d of repClients.docs) {
      batch.update(d.ref, { repId: '', updatedAt: now });
      await commitIfFull();
    }
    batch.delete(targetRef);
    await batch.commit();

    res.json({ ok: true });
  })
);

// --- Supervisor / Accountant Team Endpoint ---
app.get(
  '/api/supervisor/team',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    if (me.role !== 'supervisor' && me.role !== 'accountant' && me.role !== 'admin') {
      res.status(403).json({ error: 'غير مصرح بعرض بيانات الفريق.' });
      return;
    }

    const db = getDb();
    let teamRows: UserDoc[];
    const staffNameMap = new Map<string, string>();

    const allSnap = await db.collection('users').get();
    const allUsers = allSnap.docs.map((d) =>
      normalizeUserDoc(d.id, d.data() as Record<string, unknown>)
    );
    for (const u of allUsers) staffNameMap.set(u.id, u.fullName);

    if (me.role === 'admin') {
      teamRows = allUsers.filter(
        (u) => u.role === 'rep' || u.role === 'supervisor' || u.role === 'accountant'
      );
    } else if (me.role === 'supervisor') {
      teamRows = allUsers.filter((u) => u.role === 'rep' && u.supervisorId === me.id);
    } else {
      teamRows = allUsers.filter((u) => u.role === 'rep' && u.accountantId === me.id);
    }

    teamRows.sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
    const team = teamRows.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      phone: u.phone,
      email: u.email,
      governorate: u.governorate,
      territory: u.territory,
      role: u.role,
      status: u.status,
      supervisorId: u.supervisorId || null,
      supervisorName: u.supervisorId ? staffNameMap.get(u.supervisorId) || '' : '',
      accountantId: u.accountantId || null,
      accountantName: u.accountantId ? staffNameMap.get(u.accountantId) || '' : '',
      unreadNotifications: 0,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    }));

    res.json({ team });
  })
);

// --- Clients Directory Endpoints ---
function mapClientDoc(c: Record<string, unknown>, docId: string, staffNameMap: Map<string, string>) {
  const supervisorId = typeof c.supervisorId === 'string' && c.supervisorId ? c.supervisorId : null;
  const accountantId = typeof c.accountantId === 'string' && c.accountantId ? c.accountantId : null;
  const rawType = String(c.clientType || 'pharmacy');
  const clientType: 'doctor' | 'breeder' | 'pharmacy' | 'other' =
    rawType === 'doctor' || rawType === 'breeder' || rawType === 'pharmacy' || rawType === 'other'
      ? rawType
      : rawType === 'vet_clinic'
      ? 'doctor'
      : rawType === 'poultry_farm' || rawType === 'livestock_farm'
      ? 'breeder'
      : 'pharmacy';

  const rawSupName = supervisorId ? staffNameMap.get(supervisorId) || '' : '';
  const safeSupName = rawSupName.includes('[object') ? '' : rawSupName;
  const rawAccName = accountantId ? staffNameMap.get(accountantId) || '' : '';
  const safeAccName = rawAccName.includes('[object') ? '' : rawAccName;

  return {
    id: docId,
    accountCode: String(c.accountCode || ''),
    repId: String(c.repId || ''),
    repName: String(c.repName || ''),
    supervisorId: safeSupName ? supervisorId : null,
    supervisorName: safeSupName,
    accountantId: safeAccName ? accountantId : null,
    accountantName: safeAccName,
    clientName: String(c.clientName || ''),
    clientType,
    clientTypeCustom: typeof c.clientTypeCustom === 'string' ? c.clientTypeCustom : '',
    clientPhone: String(c.clientPhone || ''),
    governorate: String(c.governorate || ''),
    area: String(c.area || ''),
    debtBalanceUsd: Number(c.debtBalanceUsd) || 0,
    hasGps: Boolean(c.hasGps),
    gpsLat: Number(c.gpsLat) || 0,
    gpsLng: Number(c.gpsLng) || 0,
    gpsAccuracy: Number(c.gpsAccuracy) || 0,
    createdAt: toIsoString(c.createdAt, new Date().toISOString()),
    updatedAt: toIsoString(c.updatedAt, new Date().toISOString()),
  };
}

app.get(
  '/api/clients',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const scope = req.query.scope === 'mine' ? 'mine' : 'role';
    const db = getDb();

    const [usersSnap, clientsSnap] = await Promise.all([
      db.collection('users').get(),
      me.role === 'admin' && scope !== 'mine'
        ? db.collection('clients').get()
        : me.role === 'supervisor' && scope !== 'mine'
        ? db.collection('clients').where('supervisorId', '==', me.id).get()
        : me.role === 'accountant' && scope !== 'mine'
        ? db.collection('clients').where('accountantId', '==', me.id).get()
        : db.collection('clients').where('repId', '==', me.id).get(),
    ]);

    const staffNameMap = new Map<string, string>();
    for (const sDoc of usersSnap.docs) {
      const sData = normalizeUserDoc(sDoc.id, sDoc.data() as Record<string, unknown>);
      staffNameMap.set(sData.id, sData.fullName);
    }
    staffNameMap.set(me.id, me.fullName);

    const clients = clientsSnap.docs
      .map((d) => mapClientDoc(d.data() as Record<string, unknown>, d.id, staffNameMap))
      .sort((a, b) => a.clientName.localeCompare(b.clientName, 'ar'));

    res.json({ clients });
  })
);

app.post(
  '/api/clients/sync',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const db = getDb();
    const body = req.body || {};

    const clientId =
      typeof body.id === 'string'
        ? body.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    const accountCode =
      typeof body.accountCode === 'string' ? body.accountCode.trim().slice(0, 60) : '';
    const clientName =
      typeof body.clientName === 'string' ? body.clientName.trim().slice(0, 120) : '';
    const governorate =
      typeof body.governorate === 'string' ? body.governorate.trim().slice(0, 40) : '';

    if (!clientId || clientName.length < 2) {
      res.status(400).json({ error: 'اسم العميل ومعرّف العميل مطلوبان (حرفان على الأقل).' });
      return;
    }

    const validTypes = ['doctor', 'breeder', 'pharmacy', 'other'] as const;
    const clientType = validTypes.includes(body.clientType) ? body.clientType : 'pharmacy';
    const clientTypeCustom =
      clientType === 'other' && typeof body.clientTypeCustom === 'string'
        ? body.clientTypeCustom.trim().slice(0, 60)
        : '';
    const clientPhone =
      typeof body.clientPhone === 'string' ? body.clientPhone.trim().slice(0, 30) : '';
    const area = typeof body.area === 'string' ? body.area.trim().slice(0, 140) : '';
    const debtBalanceUsd = Math.round((Number(body.debtBalanceUsd) || 0) * 100) / 100;
    const hasGps = Boolean(body.hasGps);
    const gpsLat = hasGps ? Math.max(-90, Math.min(90, Number(body.gpsLat) || 0)) : 0;
    const gpsLng = hasGps ? Math.max(-180, Math.min(180, Number(body.gpsLng) || 0)) : 0;
    const gpsAccuracy = hasGps ? Math.max(0, Math.min(100000, Number(body.gpsAccuracy) || 0)) : 0;

    const assignedSupervisorId = me.role === 'rep' ? me.supervisorId || null : me.id;
    const assignedAccountantId = me.role === 'rep' ? me.accountantId || null : null;
    const now = new Date().toISOString();
    const createdAt =
      typeof body.createdAt === 'string' && body.createdAt.length >= 10
        ? body.createdAt.slice(0, 40)
        : now;

    const clientRef = db.collection('clients').doc(clientId);
    const existingSnap = await clientRef.get();

    if (existingSnap.exists) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      if (String(existingData.repId || '') !== me.id) {
        res.status(403).json({ error: 'لا تملك صلاحية الوصول إلى بيانات هذا العميل.' });
        return;
      }
      res.json({
        ok: true,
        alreadyExists: true,
        client: mapClientDoc(existingData, existingSnap.id, new Map()),
      });
      return;
    }

    const clientDoc: ClientDoc = {
      id: clientId,
      accountCode,
      repId: me.id,
      repName: me.fullName,
      supervisorId: assignedSupervisorId,
      accountantId: assignedAccountantId,
      clientName,
      clientType,
      ...(clientTypeCustom ? { clientTypeCustom } : {}),
      clientPhone,
      governorate,
      area,
      debtBalanceUsd,
      hasGps,
      gpsLat,
      gpsLng,
      gpsAccuracy,
      createdAt,
      updatedAt: now,
    };

    await clientRef.set(clientDoc);
    res.status(201).json({ ok: true, client: clientDoc });
  })
);

app.patch(
  '/api/clients/:id',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const clientId = String(req.params.id || '').trim();
    const db = getDb();

    const clientRef = db.collection('clients').doc(clientId);
    const snap = await clientRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'العميل غير موجود.' });
      return;
    }
    const existingData = snap.data() as Record<string, unknown>;
    if (me.role !== 'admin' && String(existingData.repId || '') !== me.id) {
      res.status(403).json({ error: 'لا تملك صلاحية تعديل بيانات هذا العميل.' });
      return;
    }

    const body = req.body || {};
    const clientName =
      typeof body.clientName === 'string'
        ? body.clientName.trim().slice(0, 120)
        : String(existingData.clientName || '');
    if (clientName.length < 2) {
      res.status(400).json({ error: 'اسم العميل يجب أن يكون حرفين على الأقل.' });
      return;
    }

    const validTypes = ['doctor', 'breeder', 'pharmacy', 'other'] as const;
    const clientType = validTypes.includes(body.clientType)
      ? (body.clientType as 'doctor' | 'breeder' | 'pharmacy' | 'other')
      : ((existingData.clientType as 'doctor' | 'breeder' | 'pharmacy' | 'other') || 'pharmacy');
    const clientTypeCustom =
      clientType === 'other'
        ? typeof body.clientTypeCustom === 'string'
          ? body.clientTypeCustom.trim().slice(0, 60)
          : String(existingData.clientTypeCustom || '')
        : '';
    const accountCode =
      typeof body.accountCode === 'string'
        ? body.accountCode.trim().slice(0, 60)
        : String(existingData.accountCode || '');
    const clientPhone =
      typeof body.clientPhone === 'string'
        ? body.clientPhone.trim().slice(0, 30)
        : String(existingData.clientPhone || '');
    const governorate =
      typeof body.governorate === 'string'
        ? body.governorate.trim().slice(0, 40)
        : String(existingData.governorate || '');
    const area =
      typeof body.area === 'string'
        ? body.area.trim().slice(0, 140)
        : String(existingData.area || '');
    const debtBalanceUsd =
      body.debtBalanceUsd !== undefined && Number.isFinite(Number(body.debtBalanceUsd))
        ? Math.round(Number(body.debtBalanceUsd) * 100) / 100
        : Number(existingData.debtBalanceUsd) || 0;

    const now = new Date().toISOString();
    const updates = {
      accountCode,
      clientName,
      clientType,
      clientTypeCustom,
      clientPhone,
      governorate,
      area,
      debtBalanceUsd,
      updatedAt: now,
    };

    await clientRef.update(updates);
    const updatedSnap = await clientRef.get();
    const staffNameMap = new Map<string, string>();
    const sId = typeof existingData.supervisorId === 'string' ? existingData.supervisorId : '';
    const aId = typeof existingData.accountantId === 'string' ? existingData.accountantId : '';
    if (sId) await resolveUserName(db, sId, staffNameMap);
    if (aId) await resolveUserName(db, aId, staffNameMap);

    res.json({
      ok: true,
      client: mapClientDoc(updatedSnap.data() as Record<string, unknown>, clientId, staffNameMap),
    });
  })
);

app.delete(
  '/api/clients/:id',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const clientId = String(req.params.id || '').trim();
    const db = getDb();

    const clientRef = db.collection('clients').doc(clientId);
    const snap = await clientRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'العميل غير موجود.' });
      return;
    }
    const existingData = snap.data() as Record<string, unknown>;
    if (me.role !== 'admin' && String(existingData.repId || '') !== me.id) {
      res.status(403).json({ error: 'لا تملك صلاحية حذف هذا العميل.' });
      return;
    }

    await clientRef.delete();
    res.json({ ok: true });
  })
);

// --- Visit Reports Endpoints ---
function mapReportDoc(r: VisitReportDoc, staffNameMap: Map<string, string>) {
  const invoiceAmount =
    r.invoiceAmount !== undefined ? Number(r.invoiceAmount) || 0 : Number(r.orderValueSyp) || 0;
  const invoiceCurrency: 'SYP' | 'USD' = r.invoiceCurrency === 'USD' ? 'USD' : 'SYP';
  const financialTypes = Array.isArray(r.financialTypes) ? r.financialTypes : [];
  const reportCategory: ReportCategory =
    r.reportCategory === 'personal_stop' ? 'personal_stop' : 'visit';
  const visitOutcomeType: VisitOutcomeType =
    r.visitOutcomeType === 'with_financial' || r.visitOutcomeType === 'without_financial'
      ? r.visitOutcomeType
      : financialTypes.length > 0 || invoiceAmount > 0
      ? 'with_financial'
      : '';
  const noFinancialReasons = Array.isArray(r.noFinancialReasons) ? r.noFinancialReasons : [];

  return {
    id: r.id,
    clientReportId: r.clientReportId || r.id,
    clientId: r.clientId || '',
    repId: r.repId,
    repName: r.repName,
    supervisorId: r.supervisorId || null,
    supervisorName: r.supervisorId ? staffNameMap.get(r.supervisorId) || '' : '',
    accountantId: r.accountantId || null,
    accountantName: r.accountantId ? staffNameMap.get(r.accountantId) || '' : '',
    reportCategory,
    visitOutcomeType,
    noFinancialReasons,
    governorate: r.governorate,
    area: r.area || '',
    clientName: r.clientName,
    clientType: r.clientType,
    clientPhone: r.clientPhone || '',
    financialTypes,
    invoiceAmount,
    invoiceCurrency,
    hasVoiceNote: Boolean(r.hasVoiceNote),
    voiceNoteDurationSec: Number(r.voiceNoteDurationSec) || 0,
    voiceNoteCategory: r.voiceNoteCategory || '',
    visitPurpose: r.visitPurpose || 'order',
    products: Array.isArray(r.products) ? r.products : [],
    stockAvailability: r.stockAvailability || 'full',
    orderValueSyp: Number(r.orderValueSyp) || (invoiceCurrency === 'SYP' ? invoiceAmount : 0),
    notes: r.notes || '',
    hasGps: Boolean(r.hasGps),
    gpsLat: Number(r.gpsLat) || 0,
    gpsLng: Number(r.gpsLng) || 0,
    gpsAccuracy: Number(r.gpsAccuracy) || 0,
    photoCount: Number(r.photoCount) || 0,
    visitedAtIso: toIsoString(r.visitedAtIso, new Date().toISOString()),
    reviewStatus: r.reviewStatus || 'pending',
    supervisorNotes: r.supervisorNotes || '',
    reviewedBy: r.reviewedBy || '',
    reviewedAtIso: toIsoString(r.reviewedAtIso, ''),
  };
}

app.get(
  '/api/reports',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const scope = req.query.scope === 'mine' ? 'mine' : 'role';
    const db = getDb();

    const [usersSnap, reportsSnap] = await Promise.all([
      db.collection('users').get(),
      me.role === 'admin' && scope !== 'mine'
        ? db.collection('visit_reports').get()
        : me.role === 'supervisor' && scope !== 'mine'
        ? db.collection('visit_reports').where('supervisorId', '==', me.id).get()
        : me.role === 'accountant' && scope !== 'mine'
        ? db.collection('visit_reports').where('accountantId', '==', me.id).get()
        : db.collection('visit_reports').where('repId', '==', me.id).get(),
    ]);

    const staffNameMap = new Map<string, string>();
    for (const sDoc of usersSnap.docs) {
      const sData = normalizeUserDoc(sDoc.id, sDoc.data() as Record<string, unknown>);
      staffNameMap.set(sData.id, sData.fullName);
    }
    staffNameMap.set(me.id, me.fullName);

    const reports = reportsSnap.docs
      .map((d) => mapReportDoc(d.data() as VisitReportDoc, staffNameMap))
      .sort((a, b) => b.visitedAtIso.localeCompare(a.visitedAtIso));

    res.json({ reports });
  })
);

app.get(
  '/api/reports/:id',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const reportId = String(req.params.id || '').trim();
    const db = getDb();

    const reportSnap = await db.collection('visit_reports').doc(reportId).get();
    if (!reportSnap.exists) {
      res.status(404).json({ error: 'التقرير غير موجود أو تم حذفه.' });
      return;
    }
    const report = reportSnap.data() as VisitReportDoc;

    const allowed =
      me.role === 'admin' ||
      report.repId === me.id ||
      (me.role === 'supervisor' && report.supervisorId === me.id) ||
      (me.role === 'accountant' && report.accountantId === me.id);

    if (!allowed) {
      res.status(403).json({ error: 'غير مصرح بعرض تفاصيل هذا التقرير.' });
      return;
    }

    const staffNameMap = new Map<string, string>();
    if (report.supervisorId) {
      await resolveUserName(db, report.supervisorId, staffNameMap);
    }
    if (report.accountantId) {
      await resolveUserName(db, report.accountantId, staffNameMap);
    }

    res.json({ report: mapReportDoc(report, staffNameMap) });
  })
);

app.post(
  '/api/reports/sync',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const db = getDb();
    const body = req.body || {};

    const clientReportId =
      typeof body.clientReportId === 'string'
        ? body.clientReportId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    const reportCategory: ReportCategory =
      body.reportCategory === 'personal_stop' ? 'personal_stop' : 'visit';
    const rawClientName =
      typeof body.clientName === 'string' ? body.clientName.trim().slice(0, 120) : '';
    const clientName =
      reportCategory === 'personal_stop'
        ? rawClientName || 'توقف لأسباب خاصة'
        : rawClientName;
    const governorate =
      typeof body.governorate === 'string' && body.governorate.trim()
        ? body.governorate.trim().slice(0, 40)
        : me.governorate;

    if (!clientReportId || (reportCategory === 'visit' && clientName.length < 2)) {
      res
        .status(400)
        .json({ error: 'بيانات التقرير غير مكتملة (معرّف التقرير واسم العميل مطلوبان).' });
      return;
    }

    const validClientTypes = [
      'doctor',
      'breeder',
      'pharmacy',
      'vet_pharmacy',
      'poultry_farm',
      'livestock_farm',
      'vet_clinic',
      'distributor',
    ];
    const validFinancialTypes = ['cash_invoice', 'credit_invoice', 'account_invoice'] as const;
    const validNoFinancialReasons = [
      'client_present_no_financial',
      'client_absent',
      'shop_closed',
    ] as const;
    const validPurposes = [
      'promotion',
      'order',
      'inventory_check',
      'collection',
      'technical_support',
    ];
    const validStock = ['full', 'partial', 'out_of_stock'];

    const clientId =
      typeof body.clientId === 'string'
        ? body.clientId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    const clientType = validClientTypes.includes(body.clientType) ? body.clientType : 'pharmacy';

    const visitOutcomeType: VisitOutcomeType =
      reportCategory === 'personal_stop'
        ? ''
        : body.visitOutcomeType === 'without_financial'
        ? 'without_financial'
        : body.visitOutcomeType === 'with_financial'
        ? 'with_financial'
        : '';

    const financialTypes =
      visitOutcomeType === 'without_financial' || reportCategory === 'personal_stop'
        ? []
        : Array.isArray(body.financialTypes)
        ? (Array.from(
            new Set(
              body.financialTypes.filter((t: unknown) =>
                (validFinancialTypes as readonly string[]).includes(String(t))
              )
            )
          ) as ('cash_invoice' | 'credit_invoice' | 'account_invoice')[])
        : [];

    const noFinancialReasons =
      visitOutcomeType === 'without_financial' && Array.isArray(body.noFinancialReasons)
        ? (Array.from(
            new Set(
              body.noFinancialReasons.filter((r: unknown) =>
                (validNoFinancialReasons as readonly string[]).includes(String(r))
              )
            )
          ) as NoFinancialReason[])
        : [];

    const invoiceCurrency: 'SYP' | 'USD' = body.invoiceCurrency === 'USD' ? 'USD' : 'SYP';
    const rawInvoiceAmount =
      visitOutcomeType === 'without_financial' || reportCategory === 'personal_stop'
        ? 0
        : Number(body.invoiceAmount ?? body.orderValueSyp) || 0;
    const invoiceAmount = Math.min(1000000000, Math.max(0, rawInvoiceAmount));
    const roundedInvoiceAmount =
      invoiceCurrency === 'USD'
        ? Math.round(invoiceAmount * 100) / 100
        : Math.round(invoiceAmount);

    const visitPurpose = validPurposes.includes(body.visitPurpose) ? body.visitPurpose : 'order';
    const stockAvailability = validStock.includes(body.stockAvailability)
      ? body.stockAvailability
      : 'full';

    const products = Array.isArray(body.products)
      ? body.products
          .filter((p: unknown) => typeof p === 'string')
          .map((p: string) => p.trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 15)
      : [];

    const photosInput = Array.isArray(body.photos) ? body.photos.slice(0, 3) : [];
    const validPhotos: { id: string; dataUrl: string; caption: string }[] = [];
    for (const p of photosInput) {
      if (
        p &&
        typeof p.id === 'string' &&
        typeof p.dataUrl === 'string' &&
        /^data:image\/(jpeg|jpg|png|webp);base64,/.test(p.dataUrl) &&
        p.dataUrl.length <= 380000
      ) {
        validPhotos.push({
          id: p.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || `ph_${Date.now()}`,
          dataUrl: p.dataUrl,
          caption: typeof p.caption === 'string' ? p.caption.trim().slice(0, 200) : '',
        });
      }
    }

    const rawVoice = body.voiceNote;
    let validVoiceNote: {
      dataUrl: string;
      mimeType: string;
      durationSec: number;
      category: 'technical' | 'financial' | 'both';
    } | null = null;
    if (
      rawVoice &&
      typeof rawVoice.dataUrl === 'string' &&
      /^data:audio\/[a-zA-Z0-9.+-]+(?:;[^,]*)?,/.test(rawVoice.dataUrl) &&
      rawVoice.dataUrl.length <= 900000
    ) {
      const cat =
        rawVoice.category === 'technical' ||
        rawVoice.category === 'financial' ||
        rawVoice.category === 'both'
          ? rawVoice.category
          : 'both';
      validVoiceNote = {
        dataUrl: rawVoice.dataUrl,
        mimeType:
          typeof rawVoice.mimeType === 'string'
            ? rawVoice.mimeType.slice(0, 80)
            : 'audio/webm',
        durationSec: Math.max(1, Math.min(360, Math.round(Number(rawVoice.durationSec) || 1))),
        category: cat,
      };
    }

    const orderValueSyp = invoiceCurrency === 'SYP' ? Math.round(roundedInvoiceAmount) : 0;
    const hasGps = Boolean(body.hasGps);
    const gpsLat = hasGps ? Math.max(-90, Math.min(90, Number(body.gpsLat) || 0)) : 0;
    const gpsLng = hasGps ? Math.max(-180, Math.min(180, Number(body.gpsLng) || 0)) : 0;
    const gpsAccuracy = hasGps ? Math.max(0, Math.min(100000, Number(body.gpsAccuracy) || 0)) : 0;
    const visitedAtIso =
      typeof body.visitedAtIso === 'string' && body.visitedAtIso.length >= 10
        ? body.visitedAtIso.slice(0, 40)
        : new Date().toISOString();

    const assignedSupervisorId = me.role === 'rep' ? me.supervisorId || null : me.id;
    const assignedAccountantId = me.role === 'rep' ? me.accountantId || null : null;
    const now = new Date().toISOString();

    const reportRef = db.collection('visit_reports').doc(clientReportId);
    const existingSnap = await reportRef.get();

    if (existingSnap.exists && existingSnap.data()?.repId !== me.id) {
      res.status(403).json({ error: 'لا تملك صلاحية تعديل هذا التقرير.' });
      return;
    }

    if (!existingSnap.exists) {
      const reportDoc: VisitReportDoc = {
        id: clientReportId,
        clientReportId,
        clientId,
        repId: me.id,
        repName: me.fullName,
        supervisorId: assignedSupervisorId,
        accountantId: assignedAccountantId,
        reportCategory,
        visitOutcomeType,
        noFinancialReasons,
        governorate,
        area: typeof body.area === 'string' ? body.area.trim().slice(0, 100) : '',
        clientName,
        clientType,
        clientPhone: typeof body.clientPhone === 'string' ? body.clientPhone.trim().slice(0, 30) : '',
        financialTypes,
        invoiceAmount: roundedInvoiceAmount,
        invoiceCurrency,
        hasVoiceNote: Boolean(validVoiceNote),
        voiceNoteDurationSec: validVoiceNote ? validVoiceNote.durationSec : 0,
        voiceNoteCategory: validVoiceNote ? validVoiceNote.category : '',
        visitPurpose,
        products,
        stockAvailability,
        orderValueSyp,
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 1500) : '',
        hasGps,
        gpsLat,
        gpsLng,
        gpsAccuracy,
        photoCount: validPhotos.length,
        visitedAtIso,
        reviewStatus: 'pending',
        supervisorNotes: '',
        reviewedBy: '',
        reviewedAtIso: '',
        createdAt: now,
        updatedAt: now,
      };
      await reportRef.set(reportDoc);

      const ntfTitle =
        reportCategory === 'personal_stop'
          ? 'إشعار توقف لأسباب خاصة'
          : 'استمارة إثبات زيارة جديدة';
      const ntfBody =
        reportCategory === 'personal_stop'
          ? `أرسل المندوب ${me.fullName} إشعار توقف لأسباب خاصة (${governorate}). اضغط لعرض التفاصيل.`
          : `أرسل المندوب ${me.fullName} استمارة إثبات زيارة: ${clientName} (${governorate}). اضغط لعرض التفاصيل.`;

      const notifyTargets = new Set<string>();
      if (assignedSupervisorId && assignedSupervisorId !== me.id) {
        notifyTargets.add(assignedSupervisorId);
      }
      if (assignedAccountantId && assignedAccountantId !== me.id) {
        notifyTargets.add(assignedAccountantId);
      }
      for (const targetUserId of notifyTargets) {
        await addNotification(db, targetUserId, ntfTitle, ntfBody, 'new_report', clientReportId);
      }
    }

    for (const photo of validPhotos) {
      const photoRef = reportRef.collection('photos').doc(photo.id);
      const photoSnap = await photoRef.get();
      if (!photoSnap.exists) {
        await photoRef.set({
          id: photo.id,
          reportId: clientReportId,
          repId: me.id,
          dataUrl: photo.dataUrl,
          caption: photo.caption,
          createdAt: now,
        });
      }
    }

    if (validVoiceNote) {
      const voiceRef = reportRef.collection('voice_notes').doc('primary');
      const voiceSnap = await voiceRef.get();
      if (!voiceSnap.exists) {
        await voiceRef.set({
          id: 'primary',
          reportId: clientReportId,
          repId: me.id,
          dataUrl: validVoiceNote.dataUrl,
          mimeType: validVoiceNote.mimeType,
          durationSec: validVoiceNote.durationSec,
          category: validVoiceNote.category,
          createdAt: now,
        });
      }
    }

    res.status(201).json({ ok: true, id: clientReportId });
  })
);

app.get(
  '/api/reports/:id/photos',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const reportId = String(req.params.id || '').trim();
    const db = getDb();

    const reportSnap = await db.collection('visit_reports').doc(reportId).get();
    if (!reportSnap.exists) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }
    const report = reportSnap.data() as VisitReportDoc;

    const allowed =
      me.role === 'admin' ||
      report.repId === me.id ||
      (me.role === 'supervisor' && report.supervisorId === me.id) ||
      (me.role === 'accountant' && report.accountantId === me.id);

    if (!allowed) {
      res.status(403).json({ error: 'غير مصرح بمشاهدة صور هذا التقرير.' });
      return;
    }

    const photosSnap = await db
      .collection('visit_reports')
      .doc(reportId)
      .collection('photos')
      .get();
    const photos = photosSnap.docs.map((d) => ({
      id: d.id,
      dataUrl: String(d.data()?.dataUrl || ''),
      caption: String(d.data()?.caption || ''),
    }));

    res.json({ photos });
  })
);

app.get(
  '/api/reports/:id/voice-note',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const reportId = String(req.params.id || '').trim();
    const db = getDb();

    const reportSnap = await db.collection('visit_reports').doc(reportId).get();
    if (!reportSnap.exists) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }
    const report = reportSnap.data() as VisitReportDoc;

    const allowed =
      me.role === 'admin' ||
      report.repId === me.id ||
      (me.role === 'supervisor' && report.supervisorId === me.id) ||
      (me.role === 'accountant' && report.accountantId === me.id);

    if (!allowed) {
      res.status(403).json({ error: 'غير مصرح بالاستماع إلى ملاحظات هذا التقرير.' });
      return;
    }

    const voiceSnap = await db
      .collection('visit_reports')
      .doc(reportId)
      .collection('voice_notes')
      .doc('primary')
      .get();

    if (!voiceSnap.exists) {
      res.json({ voiceNote: null });
      return;
    }

    const vData = voiceSnap.data() || {};
    res.json({
      voiceNote: {
        dataUrl: String(vData.dataUrl || ''),
        mimeType: String(vData.mimeType || 'audio/webm'),
        durationSec: Number(vData.durationSec) || 0,
        category: String(vData.category || 'both'),
      },
    });
  })
);

app.patch(
  '/api/reports/:id/review',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const reportId = String(req.params.id || '').trim();
    const db = getDb();

    const reportRef = db.collection('visit_reports').doc(reportId);
    const reportSnap = await reportRef.get();
    if (!reportSnap.exists) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }
    const report = reportSnap.data() as VisitReportDoc;

    const allowed =
      me.role === 'admin' || (me.role === 'supervisor' && report.supervisorId === me.id);
    if (!allowed) {
      res.status(403).json({ error: 'يمكن للمشرف المسؤول أو مدير النظام فقط مراجعة هذا التقرير.' });
      return;
    }

    const reviewStatus: 'pending' | 'approved' | 'follow_up' = [
      'pending',
      'approved',
      'follow_up',
    ].includes(req.body?.reviewStatus)
      ? req.body.reviewStatus
      : 'pending';
    const supervisorNotes =
      typeof req.body?.supervisorNotes === 'string'
        ? req.body.supervisorNotes.trim().slice(0, 1000)
        : '';
    const now = new Date().toISOString();

    await reportRef.update({
      reviewStatus,
      supervisorNotes,
      reviewedBy: me.fullName,
      reviewedAtIso: now,
      updatedAt: now,
    });

    const statusAr =
      reviewStatus === 'approved'
        ? 'تم اعتماد التقرير'
        : reviewStatus === 'follow_up'
        ? 'تم تحديد التقرير للمتابعة'
        : 'تم إرجاع التقرير لقيد المراجعة';
    await addNotification(
      db,
      report.repId,
      `${statusAr}: ${report.clientName}`,
      supervisorNotes ? `ملاحظة ${me.fullName}: ${supervisorNotes}` : `تمت مراجعة التقرير بواسطة ${me.fullName}.`,
      'report_reviewed',
      reportId
    );

    res.json({ ok: true });
  })
);

app.delete(
  '/api/reports/:id',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const reportId = String(req.params.id || '').trim();
    const db = getDb();

    const reportRef = db.collection('visit_reports').doc(reportId);
    const reportSnap = await reportRef.get();
    if (!reportSnap.exists) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }
    const report = reportSnap.data() as VisitReportDoc;

    const allowed =
      me.role === 'admin' ||
      (me.role === 'supervisor' && report.supervisorId === me.id) ||
      (report.repId === me.id && report.reviewStatus === 'pending');

    if (!allowed) {
      res.status(403).json({ error: 'لا تملك صلاحية حذف هذا التقرير.' });
      return;
    }

    const [photosSnap, voiceSnap] = await Promise.all([
      reportRef.collection('photos').get(),
      reportRef.collection('voice_notes').get(),
    ]);
    const batch = db.batch();
    for (const pDoc of photosSnap.docs) {
      batch.delete(pDoc.ref);
    }
    for (const vDoc of voiceSnap.docs) {
      batch.delete(vDoc.ref);
    }
    batch.delete(reportRef);
    await batch.commit();

    res.json({ ok: true });
  })
);

// --- Admin Excel Template & Client Import ---
function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicLookup(raw: unknown): string {
  return toAsciiDigits(String(raw || ''))
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ');
}

const GOV_SUFFIX_WORDS = new Set([
  'دمشق',
  'ريف دمشق',
  'حلب',
  'حمص',
  'حماه',
  'اللاذقيه',
  'طرطوس',
  'ادلب',
  'درعا',
  'السويداء',
  'دير الزور',
  'الحسكه',
  'الرقه',
  'القنيطره',
]);

function stripErpStaffDecorations(rawText: string): string {
  let s = normalizeArabicLookup(rawText);
  // Remove leading numeric ERP code e.g. "139-" or "13502-" or "1458 -"
  s = s.replace(/^\d+\s*[-_/.:\s]*/g, '');
  // Remove common prefixes/titles
  s = s
    .replace(/\bكول\s*سنتر\b/g, ' ')
    .replace(/(?:^|[\s/\\-])(د|ا|م)\s*[./]\s*/g, ' ')
    .replace(/\b(الدكتور|دكتور|الاستاذ|استاذ|المهندس|مهندس)\b/g, ' ');
  // Split by '-' or '/' to drop trailing governorate names like "- طرطوس"
  const parts = s
    .split(/[-/]+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !GOV_SUFFIX_WORDS.has(p));
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function smartMatchStaffUser(rawText: string, candidates: UserDoc[]): UserDoc | undefined {
  const normRaw = normalizeArabicLookup(rawText);
  if (!normRaw) return undefined;

  // 1. Exact fullName or username match
  for (const u of candidates) {
    if (normalizeArabicLookup(u.fullName) === normRaw) return u;
    if (u.username && normalizeArabicLookup(u.username) === normRaw) return u;
  }

  // 2. Exact stripped-ERP match (e.g. "139-د. شادي حمود - طرطوس" -> "شادي حمود")
  const stripped = stripErpStaffDecorations(rawText);
  if (stripped) {
    const exactStrippedMatches = candidates.filter(
      (u) => stripErpStaffDecorations(u.fullName) === stripped || normalizeArabicLookup(u.fullName) === stripped
    );
    if (exactStrippedMatches.length === 1) return exactStrippedMatches[0];
  }

  // 3. Token-subset match: require at least 2 DISTINCT tokens so single-word or repeated-word names (e.g. "أحمد" or "علي علي") don't swallow other reps (e.g. "ابراهيم علي")
  const hayTokens = new Set((stripped || normRaw).split(/[^a-z0-9\u0621-\u064a]+/).filter(Boolean));
  const tokenMatches = candidates.filter((u) => {
    const candClean = stripErpStaffDecorations(u.fullName) || normalizeArabicLookup(u.fullName);
    const candTokens = candClean
      .split(/[^a-z0-9\u0621-\u064a]+/)
      .filter((t) => t.length >= 2);
    const uniqueCandTokens = Array.from(new Set(candTokens));
    if (uniqueCandTokens.length < 2) return false;
    return uniqueCandTokens.every((t) => hayTokens.has(t));
  });

  if (tokenMatches.length === 1) return tokenMatches[0];
  return undefined;
}

function extractExcelCellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    const out = String(val).trim();
    return out.includes('[object') ? '' : out;
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      if (val.result instanceof Date) {
        return val.result.toISOString();
      }
      if (typeof val.result === 'object') {
        if ('error' in val.result) return '';
        if ('text' in val.result && typeof (val.result as { text?: unknown }).text === 'string') {
          return String((val.result as { text: string }).text).trim();
        }
        if ('richText' in val.result && Array.isArray((val.result as { richText?: unknown[] }).richText)) {
          return (val.result as { richText: Array<{ text?: unknown }> }).richText
            .map((rt) => String(rt.text || ''))
            .join('')
            .trim();
        }
        return '';
      }
      const resStr = String(val.result).trim();
      return resStr.includes('[object') ? '' : resStr;
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((rt) => String(rt.text || '')).join('').trim();
    }
    if ('error' in val) {
      return '';
    }
    if (typeof cell.text === 'string' && cell.text.trim() && !cell.text.includes('[object')) {
      return cell.text.trim();
    }
    return '';
  }
  const fallback = String(val).trim();
  return fallback.includes('[object') ? '' : fallback;
}

const ARABIC_TO_LATIN_MAP: Record<string, string> = {
  ا: 'a',
  أ: 'a',
  إ: 'a',
  آ: 'a',
  ب: 'b',
  ت: 't',
  ة: 't',
  ث: 'th',
  ج: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'w',
  ؤ: 'w',
  ي: 'y',
  ى: 'y',
  ئ: 'y',
  ء: '',
};

function isMeaningfulStaffCell(rawText: string): boolean {
  if (!rawText || rawText.includes('[object')) return false;
  const norm = normalizeArabicLookup(rawText);
  if (!norm || norm === 'object object') return false;
  const cleaned = stripErpStaffDecorations(rawText)
    .replace(/[^a-z\u0621-\u064a\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const lettersOnly = cleaned.replace(/\s+/g, '');
  if (lettersOnly.length < 2) return false;
  const ignoredWords = new Set([
    'لا يوجد',
    'لايوجد',
    'بدون',
    'غير محدد',
    'غيرمعروف',
    'فارغ',
    'مفرق',
    'عام',
    'object object',
    'none',
    'null',
    'na',
    'n/a',
  ]);
  if (ignoredWords.has(cleaned)) return false;
  return true;
}

function cleanExcelStaffDisplayName(rawText: string): string {
  const stripped = toAsciiDigits(String(rawText || '')).trim();
  if (!stripped) return '';
  // Remove leading ERP digits and separators e.g. "139-د. شادي حمود - طرطوس"
  let name = stripped.replace(/^\d+\s*[-_/:.\\]+\s*/g, '').trim();
  const parts = name
    .split(/[-/]+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !GOV_SUFFIX_WORDS.has(normalizeArabicLookup(p)));
  const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
  return (joined.length >= 2 ? joined : name).slice(0, 100);
}

function buildUniqueExcelUsername(
  displayName: string,
  rolePrefix: 'rep' | 'sup' | 'acc',
  usedUsernames: Set<string>
): string {
  const normalized = toAsciiDigits(displayName)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  let latin = '';
  for (const ch of normalized) {
    if (ARABIC_TO_LATIN_MAP[ch] !== undefined) {
      latin += ARABIC_TO_LATIN_MAP[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      latin += ch;
    } else if (/[\s._-]/.test(ch)) {
      latin += '_';
    }
  }
  latin = latin.replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20);
  const base = latin.length >= 3 ? `${rolePrefix}_${latin}`.slice(0, 26) : `${rolePrefix}_user`;
  let candidate = base;
  let counter = 1;
  while (usedUsernames.has(candidate)) {
    counter += 1;
    candidate = `${base.slice(0, 24)}_${counter}`;
  }
  usedUsernames.add(candidate);
  return candidate;
}

function generateReadableTempPassword(length = 10): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += alphabet[bytes[i] % alphabet.length];
  }
  return result;
}

function parseExcelDebtNumber(cell: ExcelJS.Cell): number {
  const rawVal = cell.value;
  if (typeof rawVal === 'number') {
    return Number.isFinite(rawVal) ? Math.round(rawVal * 100) / 100 : 0;
  }
  if (
    rawVal &&
    typeof rawVal === 'object' &&
    'result' in rawVal &&
    typeof rawVal.result === 'number'
  ) {
    return Number.isFinite(rawVal.result) ? Math.round(rawVal.result * 100) / 100 : 0;
  }

  let text = toAsciiDigits(extractExcelCellText(cell));
  if (!text) return 0;

  // Strip invisible Unicode bidi/formatting marks, BOM, NBSP, and currency markers BEFORE parenthesis detection
  text = text
    .replace(/[\u00A0\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/(usd|syp|ل\.س|ل س|دولار|ليرة|\$)/gi, '')
    .trim();

  const isParenNegative = /^\(.*\)$/.test(text);
  const hasTrailingMinus = /-$/.test(text);
  if (isParenNegative) text = text.slice(1, -1).trim();
  if (hasTrailingMinus) text = `-${text.slice(0, -1).trim()}`;

  // Convert Arabic decimal/thousands marks before stripping remaining formatting characters
  text = text.replace(/٫/g, '.').replace(/٬/g, ',');
  text = text.replace(/[()]/g, '').replace(/\s+/g, '');

  // Keep only digits, sign, comma, and dot
  text = text.replace(/[^0-9.,+-]/g, '');
  if (!text) return 0;

  const hasComma = text.includes(',');
  const hasDot = text.includes('.');
  if (hasComma && hasDot) {
    if (text.lastIndexOf('.') > text.lastIndexOf(',')) {
      // Standard EN: 1,234.56
      text = text.replace(/,/g, '');
    } else {
      // EU format: 1.234,56
      text = text.replace(/\./g, '').replace(',', '.');
    }
  } else if (hasComma) {
    // 1,234 or 1,234,567 vs decimal 125,50
    if (/^[+-]?\d{1,3}(,\d{3})+$/.test(text)) {
      text = text.replace(/,/g, '');
    } else if ((text.match(/,/g) || []).length === 1 && /,\d{1,2}$/.test(text)) {
      text = text.replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if ((text.match(/\./g) || []).length > 1) {
    // Multiple dots as thousands separators (1.234.567)
    text = text.replace(/\./g, '');
  }

  const num = Number(text);
  if (!Number.isFinite(num)) return 0;
  const signed = (isParenNegative || hasTrailingMinus) && num > 0 ? -num : num;
  return Math.round(signed * 100) / 100;
}

function parseCsvRows(csvText: string): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(cell);
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && cleaned[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) {
    rows.push(row);
  }
  return rows;
}

app.get(
  '/api/admin/clients/template',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'أكبيطرة الميداني';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet('بيانات العملاء', {
      views: [{ rightToLeft: true }],
    });

    sheet.columns = [
      { header: 'رمز الحساب', key: 'accountCode', width: 20 },
      { header: 'اسم العميل', key: 'clientName', width: 32 },
      { header: 'رصيد الحساب $', key: 'debtBalanceUsd', width: 18 },
      { header: 'المندوب', key: 'repName', width: 24 },
      { header: 'مشرف المندوبين', key: 'supervisorName', width: 24 },
      { header: 'المحاسب المشرف', key: 'accountantName', width: 24 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 28;
    headerRow.eachCell((cell) => {
      cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF94A3B8' } },
        bottom: { style: 'medium', color: { argb: 'FF0F766E' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    sheet.autoFilter = 'A1:F1';

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="akbaytara_clients_template.xlsx"'
    );
    res.send(Buffer.from(buffer));
  })
);

app.post(
  '/api/admin/clients/import',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res) => {
    const rawBase64 = typeof req.body?.base64 === 'string' ? req.body.base64.trim() : '';
    if (!rawBase64) {
      res.status(400).json({ error: 'يرجى إرفاق ملف إكسيل صالح (.xlsx).' });
      return;
    }

    const rawDefaultPassword =
      typeof req.body?.defaultPassword === 'string' ? req.body.defaultPassword.trim() : '';
    if (rawDefaultPassword && rawDefaultPassword.length < 6) {
      res.status(400).json({
        error: 'كلمة المرور الافتراضية للحسابات الجديدة يجب أن لا تقل عن ٦ أحرف.',
      });
      return;
    }

    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length < 32 || buffer.length > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'حجم ملف الإكسيل غير صالح (الحد الأقصى ٥ ميغابايت).' });
      return;
    }
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const isZipXlsx =
      buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    const isCsvFile = fileName.toLowerCase().endsWith('.csv') || !isZipXlsx;

    const workbook = new ExcelJS.Workbook();
    if (isZipXlsx) {
      try {
        await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
      } catch {
        res.status(400).json({ error: 'تعذر قراءة ملف الإكسيل. تأكد من سلامة الملف.' });
        return;
      }
    } else if (isCsvFile) {
      const text = buffer.toString('utf8');
      if (!text.includes(',') || text.includes('\u0000')) {
        res.status(400).json({ error: 'صيغة الملف غير مدعومة، يرجى استخدام قالب .xlsx أو .csv الرسمي.' });
        return;
      }
      const csvRows = parseCsvRows(text);
      if (csvRows.length < 2) {
        res.status(400).json({ error: 'ملف CSV فارغ أو لا يحتوي على صفوف بيانات.' });
        return;
      }
      const csvSheet = workbook.addWorksheet('CSV');
      for (const r of csvRows) {
        csvSheet.addRow(r);
      }
    }

    const sheet = workbook.worksheets[0];
    if (!sheet) {
      res.status(400).json({ error: 'ملف الإكسيل لا يحتوي على أي ورقة عمل.' });
      return;
    }

    // Auto-detect header row within rows 1..5
    let headerRowIndex = 1;
    let colAccountCode = 1;
    let colClientName = 2;
    let colDebt = 3;
    let colRep = 4;
    let colSup = 5;
    let colAcc = 6;

    const maxHeaderScan = Math.min(5, sheet.rowCount);
    for (let r = 1; r <= maxHeaderScan; r++) {
      const candidateRow = sheet.getRow(r);
      let hits = 0;
      let tmpCode = colAccountCode;
      let tmpName = colClientName;
      let tmpDebt = colDebt;
      let tmpRep = colRep;
      let tmpSup = colSup;
      let tmpAcc = colAcc;

      candidateRow.eachCell((cell, colNum) => {
        const h = normalizeArabicLookup(extractExcelCellText(cell));
        if (!h) return;
        if (h.includes('رمز') || h.includes('كود') || h.includes('رقم الحساب')) {
          tmpCode = colNum;
          hits += 1;
        } else if (h.includes('عميل') || h.includes('زبون')) {
          tmpName = colNum;
          hits += 1;
        } else if (h.includes('رصيد') || h.includes('دين') || h.includes('ذمه')) {
          tmpDebt = colNum;
          hits += 1;
        } else if (h.includes('مشرف المندوبين') || (h.includes('مشرف') && !h.includes('محاسب'))) {
          tmpSup = colNum;
          hits += 1;
        } else if (h.includes('محاسب')) {
          tmpAcc = colNum;
          hits += 1;
        } else if (h.includes('مندوب')) {
          tmpRep = colNum;
          hits += 1;
        }
      });

      if (hits >= 2) {
        headerRowIndex = r;
        colAccountCode = tmpCode;
        colClientName = tmpName;
        colDebt = tmpDebt;
        colRep = tmpRep;
        colSup = tmpSup;
        colAcc = tmpAcc;
        break;
      }
    }

    const db = getDb();
    const [usersSnap, clientsSnap] = await Promise.all([
      db.collection('users').get(),
      db.collection('clients').get(),
    ]);

    const users = usersSnap.docs.map((d) =>
      normalizeUserDoc(d.id, d.data() as Record<string, unknown>)
    );
    const corruptedUsers = users.filter(
      (u) =>
        u.fullName.includes('[object') || normalizeArabicLookup(u.fullName) === 'object object'
    );
    const corruptedUserIds = new Set(corruptedUsers.map((u) => u.id));

    const usedUsernames = new Set<string>(
      users.map((u) => (u.username || '').trim().toLowerCase()).filter(Boolean)
    );
    const repsList = users.filter((u) => u.role === 'rep' && !corruptedUserIds.has(u.id));
    const supsList = users.filter((u) => u.role === 'supervisor' && !corruptedUserIds.has(u.id));
    const accsList = users.filter((u) => u.role === 'accountant' && !corruptedUserIds.has(u.id));

    const now = new Date().toISOString();
    const autoCreatedUsers: Array<{
      id: string;
      fullName: string;
      username: string;
      role: UserRole;
      tempPassword: string;
    }> = [];
    const newUsersToSave: Array<{ ref: FirebaseFirestore.DocumentReference; data: UserDoc }> = [];
    const userLinkUpdates = new Map<
      string,
      { supervisorId?: string | null; accountantId?: string | null }
    >();

    // Clear broken links pointing to previously corrupted "[object Object]" placeholder accounts
    for (const u of users) {
      if (corruptedUserIds.has(u.id)) continue;
      const patch: { supervisorId?: string | null; accountantId?: string | null } = {};
      if (u.supervisorId && corruptedUserIds.has(u.supervisorId)) {
        patch.supervisorId = null;
        u.supervisorId = null;
      }
      if (u.accountantId && corruptedUserIds.has(u.accountantId)) {
        patch.accountantId = null;
        u.accountantId = null;
      }
      if (Object.keys(patch).length > 0) {
        userLinkUpdates.set(u.id, patch);
      }
    }

    interface ParsedExcelRow {
      rIdx: number;
      accountCode: string;
      clientName: string;
      debtBalanceUsd: number;
      repText: string;
      supText: string;
      accText: string;
    }

    const parsedRows: ParsedExcelRow[] = [];
    let skippedCount = 0;
    const warnings: string[] = [];

    const totalRows = sheet.rowCount;
    for (let rIdx = headerRowIndex + 1; rIdx <= totalRows; rIdx++) {
      const row = sheet.getRow(rIdx);
      const accountCode = extractExcelCellText(row.getCell(colAccountCode)).slice(0, 60);
      const clientName = extractExcelCellText(row.getCell(colClientName)).slice(0, 120);
      const rawDebtText = extractExcelCellText(row.getCell(colDebt));
      const repText = extractExcelCellText(row.getCell(colRep));
      const supText = extractExcelCellText(row.getCell(colSup));
      const accText = extractExcelCellText(row.getCell(colAcc));

      if (!accountCode && !clientName && !rawDebtText && !repText && !supText && !accText) {
        continue;
      }

      if (clientName.length < 2) {
        skippedCount += 1;
        warnings.push(`السطر ${rIdx}: اسم العميل مفقود أو قصير جداً.`);
        continue;
      }

      parsedRows.push({
        rIdx,
        accountCode,
        clientName,
        debtBalanceUsd: parseExcelDebtNumber(row.getCell(colDebt)),
        repText,
        supText,
        accText,
      });
    }

    const createAutoStaffUser = (
      rawText: string,
      role: 'rep' | 'supervisor' | 'accountant',
      extraLinks?: { supervisorId?: string | null; accountantId?: string | null }
    ): UserDoc => {
      const displayName = cleanExcelStaffDisplayName(rawText) || rawText.trim().slice(0, 100);
      const rolePrefix = role === 'supervisor' ? 'sup' : role === 'accountant' ? 'acc' : 'rep';
      const username = buildUniqueExcelUsername(displayName, rolePrefix, usedUsernames);
      const tempPassword = rawDefaultPassword || generateReadableTempPassword(10);
      const newId = `${rolePrefix}_imp_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
      const newUserDoc: UserDoc = {
        id: newId,
        username,
        fullName: displayName,
        phone: '',
        email: '',
        governorate: 'دمشق',
        territory: '',
        role,
        status: 'active',
        supervisorId: role === 'rep' ? extraLinks?.supervisorId ?? null : null,
        accountantId: role === 'rep' ? extraLinks?.accountantId ?? null : null,
        passwordHash: hashPassword(tempPassword),
        createdAt: now,
        updatedAt: now,
      };
      newUsersToSave.push({ ref: db.collection('users').doc(newId), data: newUserDoc });
      autoCreatedUsers.push({
        id: newId,
        fullName: displayName,
        username,
        role,
        tempPassword,
      });
      return newUserDoc;
    };

    // Pass 1: Auto-create missing supervisors and accountants so reps can link cleanly
    for (const pRow of parsedRows) {
      if (isMeaningfulStaffCell(pRow.supText) && !smartMatchStaffUser(pRow.supText, supsList)) {
        const createdSup = createAutoStaffUser(pRow.supText, 'supervisor');
        supsList.push(createdSup);
      }
      if (isMeaningfulStaffCell(pRow.accText) && !smartMatchStaffUser(pRow.accText, accsList)) {
        const createdAcc = createAutoStaffUser(pRow.accText, 'accountant');
        accsList.push(createdAcc);
      }
    }

    // Pass 2: Auto-create missing reps & link reps to Excel supervisor/accountant
    for (const pRow of parsedRows) {
      const supUser = isMeaningfulStaffCell(pRow.supText)
        ? smartMatchStaffUser(pRow.supText, supsList)
        : undefined;
      const accUser = isMeaningfulStaffCell(pRow.accText)
        ? smartMatchStaffUser(pRow.accText, accsList)
        : undefined;

      if (isMeaningfulStaffCell(pRow.repText)) {
        let repUser = smartMatchStaffUser(pRow.repText, repsList);
        if (!repUser) {
          repUser = createAutoStaffUser(pRow.repText, 'rep', {
            supervisorId: supUser?.id || null,
            accountantId: accUser?.id || null,
          });
          repsList.push(repUser);
        } else {
          const patch: { supervisorId?: string | null; accountantId?: string | null } = {};
          if (supUser && repUser.supervisorId !== supUser.id) {
            patch.supervisorId = supUser.id;
            repUser.supervisorId = supUser.id;
          }
          if (accUser && repUser.accountantId !== accUser.id) {
            patch.accountantId = accUser.id;
            repUser.accountantId = accUser.id;
          }
          if (Object.keys(patch).length > 0) {
            const existingPatch = userLinkUpdates.get(repUser.id) || {};
            userLinkUpdates.set(repUser.id, { ...existingPatch, ...patch });
          }
        }
      }
    }

    // Persist any newly created users, rep hierarchy updates, and cleanup of corrupted auto-imported accounts
    const corruptedAutoUsersToDelete = corruptedUsers.filter((u) => u.id.includes('_imp_'));
    if (
      newUsersToSave.length > 0 ||
      userLinkUpdates.size > 0 ||
      corruptedAutoUsersToDelete.length > 0
    ) {
      let uBatch = db.batch();
      let uOps = 0;
      for (const nu of newUsersToSave) {
        uBatch.set(nu.ref, nu.data);
        uOps += 1;
        if (uOps >= 400) {
          await uBatch.commit();
          uBatch = db.batch();
          uOps = 0;
        }
      }
      for (const [uid, linkPatch] of userLinkUpdates.entries()) {
        uBatch.update(db.collection('users').doc(uid), {
          ...linkPatch,
          updatedAt: now,
        });
        uOps += 1;
        if (uOps >= 400) {
          await uBatch.commit();
          uBatch = db.batch();
          uOps = 0;
        }
      }
      for (const cu of corruptedAutoUsersToDelete) {
        uBatch.delete(db.collection('users').doc(cu.id));
        uOps += 1;
        if (uOps >= 400) {
          await uBatch.commit();
          uBatch = db.batch();
          uOps = 0;
        }
      }
      if (uOps > 0) {
        await uBatch.commit();
      }
    }

    // Build client deduplication indexes
    type ClientIndexEntry = { id: string; data: Record<string, unknown> };
    const existingByCodeAndRep = new Map<string, ClientIndexEntry>();
    const existingByCodeAndName = new Map<string, ClientIndexEntry>();
    const existingByCodeBuckets = new Map<string, ClientIndexEntry[]>();
    const existingByNameAndRep = new Map<string, ClientIndexEntry>();
    const existingByNameBuckets = new Map<string, ClientIndexEntry[]>();

    const indexClient = (id: string, cData: Record<string, unknown>) => {
      const entry: ClientIndexEntry = { id, data: cData };
      const repScopeKey = String(cData.repId || '') || normalizeArabicLookup(cData.repName);
      const code = normalizeArabicLookup(cData.accountCode);
      const cname = normalizeArabicLookup(cData.clientName);

      if (code) {
        const list = existingByCodeBuckets.get(code) || [];
        list.push(entry);
        existingByCodeBuckets.set(code, list);
        if (repScopeKey) existingByCodeAndRep.set(`${repScopeKey}::${code}`, entry);
        if (cname) existingByCodeAndName.set(`${code}::${cname}`, entry);
      }
      if (cname) {
        const nList = existingByNameBuckets.get(cname) || [];
        nList.push(entry);
        existingByNameBuckets.set(cname, nList);
        if (repScopeKey) existingByNameAndRep.set(`${repScopeKey}::${cname}`, entry);
      }
    };

    for (const cDoc of clientsSnap.docs) {
      indexClient(cDoc.id, cDoc.data() as Record<string, unknown>);
    }

    let createdCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    let unlinkedRepRowsCount = 0;
    const unlinkedRepNamesSet = new Set<string>();

    let batch = db.batch();
    let batchOps = 0;

    for (const pRow of parsedRows) {
      const { accountCode, clientName, debtBalanceUsd, repText, supText, accText } = pRow;
      const repUser = isMeaningfulStaffCell(repText)
        ? smartMatchStaffUser(repText, repsList)
        : undefined;
      const supUser = isMeaningfulStaffCell(supText)
        ? smartMatchStaffUser(supText, supsList)
        : undefined;
      const accUser = isMeaningfulStaffCell(accText)
        ? smartMatchStaffUser(accText, accsList)
        : undefined;

      const resolvedRepId = repUser ? repUser.id : '';
      const resolvedRepName = repUser
        ? repUser.fullName
        : isMeaningfulStaffCell(repText)
        ? cleanExcelStaffDisplayName(repText)
        : 'غير محدد';
      const resolvedSupId = supUser ? supUser.id : repUser?.supervisorId || null;
      const resolvedAccId = accUser ? accUser.id : repUser?.accountantId || null;

      if (!repUser) {
        unlinkedRepRowsCount += 1;
        if (resolvedRepName && resolvedRepName !== 'غير محدد') {
          unlinkedRepNamesSet.add(resolvedRepName);
        }
      }

      const repScopeKey = resolvedRepId || normalizeArabicLookup(resolvedRepName);
      const normCode = normalizeArabicLookup(accountCode);
      const normClientName = normalizeArabicLookup(clientName);

      const codeBucket = normCode ? existingByCodeBuckets.get(normCode) : undefined;
      const uniqueCodeMatch = codeBucket && codeBucket.length === 1 ? codeBucket[0] : undefined;
      const nameBucket = normClientName ? existingByNameBuckets.get(normClientName) : undefined;
      const uniqueNameMatch = !normCode && nameBucket && nameBucket.length === 1 ? nameBucket[0] : undefined;

      const matched =
        (normCode && repScopeKey ? existingByCodeAndRep.get(`${repScopeKey}::${normCode}`) : undefined) ||
        (normCode && normClientName ? existingByCodeAndName.get(`${normCode}::${normClientName}`) : undefined) ||
        uniqueCodeMatch ||
        (repScopeKey && normClientName ? existingByNameAndRep.get(`${repScopeKey}::${normClientName}`) : undefined) ||
        uniqueNameMatch;

      if (matched) {
        const existingCode = String(matched.data.accountCode || '');
        const existingClientName = String(matched.data.clientName || '');
        const existingDebt = Number(matched.data.debtBalanceUsd) || 0;
        const rawExistingRepId = String(matched.data.repId || '');
        const effectiveExistingRepId = corruptedUserIds.has(rawExistingRepId) ? '' : rawExistingRepId;
        const rawExistingRepName = String(matched.data.repName || '');
        const effectiveExistingRepName = rawExistingRepName.includes('[object')
          ? ''
          : rawExistingRepName;
        const rawExistingSupId =
          typeof matched.data.supervisorId === 'string' && matched.data.supervisorId
            ? matched.data.supervisorId
            : null;
        const effectiveExistingSupId =
          rawExistingSupId && corruptedUserIds.has(rawExistingSupId) ? null : rawExistingSupId;
        const rawExistingAccId =
          typeof matched.data.accountantId === 'string' && matched.data.accountantId
            ? matched.data.accountantId
            : null;
        const effectiveExistingAccId =
          rawExistingAccId && corruptedUserIds.has(rawExistingAccId) ? null : rawExistingAccId;
        const existingGov = String(matched.data.governorate || '');

        const nextCode = accountCode || existingCode;
        const nextRepId = resolvedRepId || effectiveExistingRepId;
        const nextRepName = resolvedRepId
          ? resolvedRepName
          : resolvedRepName !== 'غير محدد'
          ? resolvedRepName
          : effectiveExistingRepName || 'غير محدد';
        const nextSupId = resolvedSupId ?? effectiveExistingSupId;
        const nextAccId = resolvedAccId ?? effectiveExistingAccId;
        const nextGov = existingGov || repUser?.governorate || supUser?.governorate || '';

        const hasChanges =
          nextCode !== existingCode ||
          clientName !== existingClientName ||
          Math.abs(debtBalanceUsd - existingDebt) > 0.005 ||
          nextRepId !== rawExistingRepId ||
          nextRepName !== rawExistingRepName ||
          nextSupId !== rawExistingSupId ||
          nextAccId !== rawExistingAccId ||
          nextGov !== existingGov;

        if (!hasChanges) {
          unchangedCount += 1;
          continue;
        }

        const ref = db.collection('clients').doc(matched.id);
        const updatePayload = {
          accountCode: nextCode,
          clientName,
          debtBalanceUsd,
          repId: nextRepId,
          repName: nextRepName,
          supervisorId: nextSupId,
          accountantId: nextAccId,
          governorate: nextGov,
          updatedAt: now,
        };
        batch.update(ref, updatePayload);
        Object.assign(matched.data, updatePayload);
        updatedCount += 1;
      } else {
        const newId = `cli_imp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const newClient: ClientDoc = {
          id: newId,
          accountCode,
          repId: resolvedRepId,
          repName: resolvedRepName,
          supervisorId: resolvedSupId,
          accountantId: resolvedAccId,
          clientName,
          clientType: 'pharmacy',
          clientPhone: '',
          governorate: repUser?.governorate || supUser?.governorate || '',
          area: '',
          debtBalanceUsd,
          hasGps: false,
          gpsLat: 0,
          gpsLng: 0,
          gpsAccuracy: 0,
          createdAt: now,
          updatedAt: now,
        };
        const ref = db.collection('clients').doc(newId);
        batch.set(ref, newClient);
        indexClient(newId, newClient as unknown as Record<string, unknown>);
        createdCount += 1;
      }

      batchOps += 1;
      if (batchOps >= 400) {
        await batch.commit();
        batch = db.batch();
        batchOps = 0;
      }
    }

    if (batchOps > 0) {
      await batch.commit();
    }

    res.json({
      ok: true,
      createdCount,
      updatedCount,
      unchangedCount,
      skippedCount,
      unlinkedRepRowsCount,
      unlinkedRepNames: Array.from(unlinkedRepNamesSet).slice(0, 30),
      autoCreatedUsers,
      warnings: warnings.slice(0, 20),
    });
  })
);

app.post(
  '/api/admin/clients/link-rep',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const fromRepName = typeof req.body?.fromRepName === 'string' ? req.body.fromRepName.trim() : '';
    const toRepId = typeof req.body?.toRepId === 'string' ? req.body.toRepId.trim() : '';
    if (!fromRepName || !toRepId) {
      res.status(400).json({ error: 'يرجى تحديد اسم المندوب المستورد وحساب المندوب المستهدف.' });
      return;
    }

    const db = getDb();
    const repSnap = await db.collection('users').doc(toRepId).get();
    if (!repSnap.exists) {
      res.status(404).json({ error: 'حساب المندوب المحدد غير موجود.' });
      return;
    }
    const repUser = normalizeUserDoc(repSnap.id, repSnap.data() as Record<string, unknown>);
    if (repUser.role !== 'rep') {
      res.status(400).json({ error: 'الحساب المحدد ليس حساب مندوب ميداني.' });
      return;
    }

    const unlinkedSnap = await db.collection('clients').where('repId', '==', '').get();
    const now = new Date().toISOString();
    let updatedCount = 0;
    let batch = db.batch();
    let batchOps = 0;

    for (const docItem of unlinkedSnap.docs) {
      const cData = docItem.data() as Record<string, unknown>;
      if (String(cData.repName || '').trim() === fromRepName) {
        batch.update(docItem.ref, {
          repId: repUser.id,
          repName: repUser.fullName,
          supervisorId: cData.supervisorId || repUser.supervisorId || null,
          accountantId: cData.accountantId || repUser.accountantId || null,
          updatedAt: now,
        });
        updatedCount += 1;
        batchOps += 1;
        if (batchOps >= 400) {
          await batch.commit();
          batch = db.batch();
          batchOps = 0;
        }
      }
    }

    if (batchOps > 0) {
      await batch.commit();
    }

    res.json({ ok: true, updatedCount, repName: repUser.fullName });
  })
);

// --- Field Journeys (رحلات المندوبين) Endpoints ---
async function allocateUniqueTripCode(db: Firestore): Promise<string> {
  const seqRef = db.collection('_server_config').doc('journey_seq');
  const nextSeq = await db.runTransaction(async (tx) => {
    const snap = await tx.get(seqRef);
    const current = snap.exists ? Number(snap.data()?.seq || 0) : 0;
    const next = current + 1;
    tx.set(seqRef, { seq: next, updatedAt: new Date().toISOString() }, { merge: true });
    return next;
  });
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `TR-${datePart}-${String(nextSeq).padStart(5, '0')}`;
}

function mapLegacyReportToJourney(
  r: VisitReportDoc,
  staffNameMap: Map<string, string>
) {
  const amount =
    r.invoiceAmount !== undefined ? Number(r.invoiceAmount) || 0 : Number(r.orderValueSyp) || 0;
  const currency: 'SYP' | 'USD' = r.invoiceCurrency === 'USD' ? 'USD' : 'SYP';
  const visitedAtIso = toIsoString(r.visitedAtIso, new Date().toISOString());
  const isPersonal = r.reportCategory === 'personal_stop';

  const photoMedia: JourneyMediaRefDoc[] = [];
  for (let i = 0; i < (Number(r.photoCount) || 0); i++) {
    photoMedia.push({
      mediaId: `legacy_photo_${i}`,
      kind: 'photo',
      mimeType: 'image/jpeg',
      durationSec: 0,
      caption: 'مستند مرفق',
      sizeKb: 0,
    });
  }

  const voiceMedia: JourneyMediaRefDoc | null = r.hasVoiceNote
    ? {
        mediaId: 'legacy_voice_primary',
        kind: 'voice',
        mimeType: 'audio/webm',
        durationSec: Number(r.voiceNoteDurationSec) || 0,
        caption: 'تسجيل صوتي',
        sizeKb: 0,
      }
    : null;

  const transactions: JourneyEventDoc['transactions'] = [];
  if (!isPersonal && r.visitOutcomeType !== 'without_financial' && amount > 0) {
    const ft = Array.isArray(r.financialTypes) && r.financialTypes[0] ? r.financialTypes[0] : 'cash_invoice';
    const mappedType =
      ft === 'credit_invoice'
        ? 'credit_sale'
        : ft === 'account_invoice'
        ? 'cash_receipt'
        : 'cash_sale';
    transactions.push({ type: mappedType, amount, currency });
  }

  const evt: JourneyEventDoc = {
    id: `evt_${r.id}`,
    type: isPersonal ? 'personal_movement' : 'active_movement',
    timestampIso: visitedAtIso,
    hasGps: Boolean(r.hasGps),
    gpsLat: Number(r.gpsLat) || 0,
    gpsLng: Number(r.gpsLng) || 0,
    gpsAccuracy: Number(r.gpsAccuracy) || 0,
    notes: r.notes || '',
    clientId: r.clientId || '',
    clientName: r.clientName || '',
    clientType: r.clientType || 'pharmacy',
    clientPhone: r.clientPhone || '',
    governorate: r.governorate || '',
    area: r.area || '',
    transactions,
    voiceMedia,
    photoMedia,
    videoMedia: null,
  };

  return {
    id: r.id,
    tripCode: `LEG-${r.id.slice(-6).toUpperCase()}`,
    repId: r.repId,
    repName: r.repName,
    supervisorId: r.supervisorId || null,
    supervisorName: r.supervisorId ? staffNameMap.get(r.supervisorId) || '' : '',
    accountantId: r.accountantId || null,
    accountantName: r.accountantId ? staffNameMap.get(r.accountantId) || '' : '',
    governorate: r.governorate || '',
    startedAtIso: visitedAtIso,
    endedAtIso: visitedAtIso,
    startPoint: {
      hasGps: Boolean(r.hasGps),
      gpsLat: Number(r.gpsLat) || 0,
      gpsLng: Number(r.gpsLng) || 0,
      gpsAccuracy: Number(r.gpsAccuracy) || 0,
      timestampIso: visitedAtIso,
    },
    startVoiceMedia: null,
    endPoint: null,
    endVoiceMedia: null,
    events: [evt],
    eventCount: 1,
    audioCount: voiceMedia ? 1 : 0,
    photoCount: photoMedia.length,
    videoCount: 0,
    gpsCount: r.hasGps ? 1 : 0,
    reviewStatus: r.reviewStatus === 'approved' ? 'approved' : 'pending',
    supervisorNotes: r.supervisorNotes || '',
    reviewedBy: r.reviewedBy || '',
    reviewedAtIso: toIsoString(r.reviewedAtIso, ''),
    editApprovalStatus: 'none' as const,
    editRequestNote: '',
    editRequestedAtIso: '',
    editApprovedBy: '',
    editApprovedAtIso: '',
    editApprovalNote: '',
    isLegacyReport: true,
    createdAt: toIsoString(r.createdAt, visitedAtIso),
    updatedAt: toIsoString(r.updatedAt, visitedAtIso),
  };
}

function mapJourneyDoc(j: JourneyDoc, staffNameMap: Map<string, string>) {
  return {
    id: j.id,
    tripCode: j.tripCode,
    repId: j.repId,
    repName: j.repName,
    supervisorId: j.supervisorId || null,
    supervisorName: j.supervisorId ? staffNameMap.get(j.supervisorId) || '' : '',
    accountantId: j.accountantId || null,
    accountantName: j.accountantId ? staffNameMap.get(j.accountantId) || '' : '',
    governorate: j.governorate || '',
    startedAtIso: toIsoString(j.startedAtIso, j.createdAt),
    endedAtIso: toIsoString(j.endedAtIso, j.createdAt),
    startPoint: j.startPoint,
    startVoiceMedia: j.startVoiceMedia || null,
    endPoint: j.endPoint || null,
    endVoiceMedia: j.endVoiceMedia || null,
    events: Array.isArray(j.events) ? j.events : [],
    eventCount: Number(j.eventCount) || (Array.isArray(j.events) ? j.events.length : 0),
    audioCount: Number(j.audioCount) || 0,
    photoCount: Number(j.photoCount) || 0,
    videoCount: Number(j.videoCount) || 0,
    gpsCount: Number(j.gpsCount) || 0,
    reviewStatus: j.reviewStatus === 'approved' ? 'approved' : 'pending',
    supervisorNotes: j.supervisorNotes || '',
    reviewedBy: j.reviewedBy || '',
    reviewedAtIso: toIsoString(j.reviewedAtIso, ''),
    editApprovalStatus:
      j.editApprovalStatus === 'requested' ||
      j.editApprovalStatus === 'approved' ||
      j.editApprovalStatus === 'rejected'
        ? j.editApprovalStatus
        : ('none' as const),
    editRequestNote: j.editRequestNote || '',
    editRequestedAtIso: toIsoString(j.editRequestedAtIso, ''),
    editApprovedBy: j.editApprovedBy || '',
    editApprovedAtIso: toIsoString(j.editApprovedAtIso, ''),
    editApprovalNote: j.editApprovalNote || '',
    isLegacyReport: false,
    createdAt: toIsoString(j.createdAt, j.startedAtIso),
    updatedAt: toIsoString(j.updatedAt, j.endedAtIso),
  };
}

function sanitizeMediaRef(raw: unknown, expectedKind: 'voice' | 'photo' | 'video'): JourneyMediaRefDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const mediaId =
    typeof obj.mediaId === 'string'
      ? obj.mediaId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
      : '';
  if (!mediaId) return null;
  return {
    mediaId,
    kind: expectedKind,
    mimeType: typeof obj.mimeType === 'string' ? obj.mimeType.slice(0, 80) : '',
    durationSec: Math.max(0, Math.min(3600, Math.round(Number(obj.durationSec) || 0))),
    caption: typeof obj.caption === 'string' ? obj.caption.trim().slice(0, 200) : '',
    sizeKb: Math.max(0, Math.round(Number(obj.sizeKb) || 0)),
  };
}

function sanitizeGpsPoint(raw: unknown, fallbackIso: string): JourneyGpsPointDoc {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const hasGps = Boolean(obj.hasGps);
  return {
    hasGps,
    gpsLat: hasGps ? Math.max(-90, Math.min(90, Number(obj.gpsLat) || 0)) : 0,
    gpsLng: hasGps ? Math.max(-180, Math.min(180, Number(obj.gpsLng) || 0)) : 0,
    gpsAccuracy: hasGps ? Math.max(0, Math.min(100000, Number(obj.gpsAccuracy) || 0)) : 0,
    timestampIso:
      typeof obj.timestampIso === 'string' && obj.timestampIso.length >= 10
        ? obj.timestampIso.slice(0, 40)
        : fallbackIso,
  };
}

app.get(
  '/api/journeys',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const scope = req.query.scope === 'mine' ? 'mine' : 'role';
    const db = getDb();

    const [usersSnap, journeysSnap, legacySnap] = await Promise.all([
      db.collection('users').get(),
      me.role === 'admin' && scope !== 'mine'
        ? db.collection('journeys').get()
        : me.role === 'supervisor' && scope !== 'mine'
        ? db.collection('journeys').where('supervisorId', '==', me.id).get()
        : me.role === 'accountant' && scope !== 'mine'
        ? db.collection('journeys').where('accountantId', '==', me.id).get()
        : db.collection('journeys').where('repId', '==', me.id).get(),
      me.role === 'admin' && scope !== 'mine'
        ? db.collection('visit_reports').get()
        : me.role === 'supervisor' && scope !== 'mine'
        ? db.collection('visit_reports').where('supervisorId', '==', me.id).get()
        : me.role === 'accountant' && scope !== 'mine'
        ? db.collection('visit_reports').where('accountantId', '==', me.id).get()
        : db.collection('visit_reports').where('repId', '==', me.id).get(),
    ]);

    const staffNameMap = new Map<string, string>();
    for (const sDoc of usersSnap.docs) {
      const sData = normalizeUserDoc(sDoc.id, sDoc.data() as Record<string, unknown>);
      staffNameMap.set(sData.id, sData.fullName);
    }
    staffNameMap.set(me.id, me.fullName);

    const seenIds = new Set<string>();
    const journeys = journeysSnap.docs.map((d) => {
      seenIds.add(d.id);
      return mapJourneyDoc(d.data() as JourneyDoc, staffNameMap);
    });

    for (const lDoc of legacySnap.docs) {
      if (seenIds.has(lDoc.id)) continue;
      journeys.push(mapLegacyReportToJourney(lDoc.data() as VisitReportDoc, staffNameMap));
    }

    journeys.sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
    res.json({ journeys });
  })
);

app.get(
  '/api/journeys/:id',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const db = getDb();

    const jSnap = await db.collection('journeys').doc(journeyId).get();
    if (jSnap.exists) {
      const j = jSnap.data() as JourneyDoc;
      const allowed =
        me.role === 'admin' ||
        j.repId === me.id ||
        (me.role === 'supervisor' && j.supervisorId === me.id) ||
        (me.role === 'accountant' && j.accountantId === me.id);
      if (!allowed) {
        res.status(403).json({ error: 'غير مصرح بعرض تفاصيل هذه الرحلة.' });
        return;
      }
      const staffNameMap = new Map<string, string>();
      if (j.supervisorId) await resolveUserName(db, j.supervisorId, staffNameMap);
      if (j.accountantId) await resolveUserName(db, j.accountantId, staffNameMap);
      res.json({ journey: mapJourneyDoc(j, staffNameMap) });
      return;
    }

    const legSnap = await db.collection('visit_reports').doc(journeyId).get();
    if (!legSnap.exists) {
      res.status(404).json({ error: 'الرحلة المطلوبة غير موجودة أو تم حذفها.' });
      return;
    }
    const leg = legSnap.data() as VisitReportDoc;
    const allowed =
      me.role === 'admin' ||
      leg.repId === me.id ||
      (me.role === 'supervisor' && leg.supervisorId === me.id) ||
      (me.role === 'accountant' && leg.accountantId === me.id);
    if (!allowed) {
      res.status(403).json({ error: 'غير مصرح بعرض تفاصيل هذه الرحلة.' });
      return;
    }
    const staffNameMap = new Map<string, string>();
    if (leg.supervisorId) await resolveUserName(db, leg.supervisorId, staffNameMap);
    if (leg.accountantId) await resolveUserName(db, leg.accountantId, staffNameMap);
    res.json({ journey: mapLegacyReportToJourney(leg, staffNameMap) });
  })
);

app.post(
  '/api/journeys/sync',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const db = getDb();
    const body = req.body || {};

    const journeyId =
      typeof body.id === 'string'
        ? body.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    if (!journeyId) {
      res.status(400).json({ error: 'معرّف الرحلة غير صالح.' });
      return;
    }

    const now = new Date().toISOString();
    const startPoint = sanitizeGpsPoint(body.startPoint, now);
    const endPoint = body.endPoint ? sanitizeGpsPoint(body.endPoint, now) : null;
    const startVoiceMedia = sanitizeMediaRef(body.startVoiceMedia, 'voice');
    const endVoiceMedia = sanitizeMediaRef(body.endVoiceMedia, 'voice');

    const rawEvents = Array.isArray(body.events) ? body.events.slice(0, 120) : [];
    const validEventTypes = [
      'idle_stop',
      'active_movement',
      'marketing_task',
      'service',
      'personal_movement',
    ] as const;
    const validTxTypes = ['cash_sale', 'credit_sale', 'cash_receipt'] as const;
    const validServiceTypes = ['transfer', 'conversion', 'maintenance', 'other'] as const;

    const events: JourneyEventDoc[] = [];
    let audioCount = (startVoiceMedia ? 1 : 0) + (endVoiceMedia ? 1 : 0);
    let photoCount = 0;
    let videoCount = 0;
    let gpsCount = (startPoint.hasGps ? 1 : 0) + (endPoint?.hasGps ? 1 : 0);

    for (const rawEv of rawEvents) {
      if (!rawEv || typeof rawEv !== 'object') continue;
      const evObj = rawEv as Record<string, unknown>;
      const evType = validEventTypes.includes(
        evObj.type as (typeof validEventTypes)[number]
      )
        ? (evObj.type as JourneyEventDoc['type'])
        : 'idle_stop';
      const evId =
        typeof evObj.id === 'string'
          ? evObj.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100)
          : `evt_${events.length + 1}`;
      const gps = sanitizeGpsPoint(evObj, startPoint.timestampIso);
      if (gps.hasGps) gpsCount += 1;

      const voiceMedia = sanitizeMediaRef(evObj.voiceMedia, 'voice');
      if (voiceMedia) audioCount += 1;

      const rawPhotos = Array.isArray(evObj.photoMedia) ? evObj.photoMedia.slice(0, 6) : [];
      const photoMedia: JourneyMediaRefDoc[] = [];
      for (const rp of rawPhotos) {
        const sanitizedP = sanitizeMediaRef(rp, 'photo');
        if (sanitizedP) photoMedia.push(sanitizedP);
      }
      photoCount += photoMedia.length;

      const videoMedia = sanitizeMediaRef(evObj.videoMedia, 'video');
      if (videoMedia) videoCount += 1;

      const rawTx = Array.isArray(evObj.transactions) ? evObj.transactions.slice(0, 5) : [];
      const transactions: NonNullable<JourneyEventDoc['transactions']> = [];
      for (const t of rawTx) {
        if (!t || typeof t !== 'object') continue;
        const tObj = t as Record<string, unknown>;
        if (!validTxTypes.includes(tObj.type as (typeof validTxTypes)[number])) continue;
        const currency = tObj.currency === 'USD' ? 'USD' : 'SYP';
        const amt = Math.max(0, Math.min(1000000000, Number(tObj.amount) || 0));
        transactions.push({
          type: tObj.type as 'cash_sale' | 'credit_sale' | 'cash_receipt',
          amount: currency === 'USD' ? Math.round(amt * 100) / 100 : Math.round(amt),
          currency,
        });
      }

      const serviceType = validServiceTypes.includes(
        evObj.serviceType as (typeof validServiceTypes)[number]
      )
        ? (evObj.serviceType as JourneyEventDoc['serviceType'])
        : undefined;

      events.push({
        id: evId,
        type: evType,
        timestampIso: gps.timestampIso,
        hasGps: gps.hasGps,
        gpsLat: gps.gpsLat,
        gpsLng: gps.gpsLng,
        gpsAccuracy: gps.gpsAccuracy,
        notes: typeof evObj.notes === 'string' ? evObj.notes.trim().slice(0, 1500) : '',
        ...(typeof evObj.clientId === 'string' && evObj.clientId
          ? { clientId: evObj.clientId.slice(0, 128) }
          : {}),
        ...(typeof evObj.clientAccountCode === 'string' && evObj.clientAccountCode
          ? { clientAccountCode: evObj.clientAccountCode.trim().slice(0, 60) }
          : {}),
        ...(typeof evObj.clientName === 'string' && evObj.clientName
          ? { clientName: evObj.clientName.trim().slice(0, 120) }
          : {}),
        ...(typeof evObj.clientType === 'string' && evObj.clientType
          ? { clientType: evObj.clientType.trim().slice(0, 40) }
          : {}),
        ...(typeof evObj.clientTypeCustom === 'string' && evObj.clientTypeCustom
          ? { clientTypeCustom: evObj.clientTypeCustom.trim().slice(0, 60) }
          : {}),
        ...(typeof evObj.clientPhone === 'string' && evObj.clientPhone
          ? { clientPhone: evObj.clientPhone.trim().slice(0, 30) }
          : {}),
        ...(typeof evObj.governorate === 'string' && evObj.governorate
          ? { governorate: evObj.governorate.trim().slice(0, 40) }
          : {}),
        ...(typeof evObj.area === 'string' && evObj.area
          ? { area: evObj.area.trim().slice(0, 140) }
          : {}),
        ...(transactions.length > 0 ? { transactions } : {}),
        ...(serviceType ? { serviceType } : {}),
        ...(typeof evObj.serviceTypeCustom === 'string' && evObj.serviceTypeCustom
          ? { serviceTypeCustom: evObj.serviceTypeCustom.trim().slice(0, 100) }
          : {}),
        voiceMedia,
        photoMedia,
        videoMedia,
      });
    }

    const journeyRef = db.collection('journeys').doc(journeyId);
    const existingSnap = await journeyRef.get();

    if (existingSnap.exists) {
      const existingData = existingSnap.data() as JourneyDoc;
      if (existingData.repId !== me.id) {
        res.status(403).json({ error: 'لا تملك صلاحية تعديل هذه الرحلة.' });
        return;
      }
      res.json({
        ok: true,
        id: journeyId,
        tripCode: existingData.tripCode,
        alreadyExists: true,
      });
      return;
    }

    const tripCode = await allocateUniqueTripCode(db);
    const assignedSupervisorId = me.role === 'rep' ? me.supervisorId || null : me.id;
    const assignedAccountantId = me.role === 'rep' ? me.accountantId || null : null;
    const governorate =
      typeof body.governorate === 'string' && body.governorate.trim()
        ? body.governorate.trim().slice(0, 40)
        : me.governorate || 'دمشق';

    const journeyDoc: JourneyDoc = {
      id: journeyId,
      tripCode,
      repId: me.id,
      repName: me.fullName,
      supervisorId: assignedSupervisorId,
      accountantId: assignedAccountantId,
      governorate,
      startedAtIso: startPoint.timestampIso,
      endedAtIso: endPoint?.timestampIso || now,
      startPoint,
      startVoiceMedia,
      endPoint,
      endVoiceMedia,
      events,
      eventCount: events.length,
      audioCount,
      photoCount,
      videoCount,
      gpsCount,
      reviewStatus: 'pending',
      supervisorNotes: '',
      reviewedBy: '',
      reviewedAtIso: '',
      createdAt: now,
      updatedAt: now,
    };

    await journeyRef.set(journeyDoc);

    const ntfTitle = `رحلة ميدانية جديدة (${tripCode})`;
    const ntfBody = `أنهى المندوب ${me.fullName} رحلته الميدانية (${events.length} حركات مسجلة) في ${governorate}. اضغط لعرض التفاصيل.`;

    const notifyTargets = new Set<string>();
    if (assignedSupervisorId && assignedSupervisorId !== me.id) {
      notifyTargets.add(assignedSupervisorId);
    }
    if (assignedAccountantId && assignedAccountantId !== me.id) {
      notifyTargets.add(assignedAccountantId);
    }
    for (const targetUserId of notifyTargets) {
      await addNotification(db, targetUserId, ntfTitle, ntfBody, 'new_journey', journeyId);
    }

    res.status(201).json({ ok: true, id: journeyId, tripCode });
  })
);

app.post(
  '/api/journeys/:id/media',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const db = getDb();

    const journeyRef = db.collection('journeys').doc(journeyId);
    const journeySnap = await journeyRef.get();
    if (!journeySnap.exists) {
      res.status(404).json({ error: 'الرحلة غير موجودة.' });
      return;
    }
    const journeyData = journeySnap.data() as JourneyDoc;
    if (journeyData.repId !== me.id) {
      res.status(403).json({ error: 'لا تملك صلاحية رفع وسائط لهذه الرحلة.' });
      return;
    }

    const body = req.body || {};
    const mediaId =
      typeof body.mediaId === 'string'
        ? body.mediaId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
        : '';
    const kind: 'voice' | 'photo' | 'video' =
      body.kind === 'photo' ? 'photo' : body.kind === 'video' ? 'video' : 'voice';
    const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';

    if (
      !mediaId ||
      !dataUrl ||
      dataUrl.length > 4500000 ||
      !/^data:(image|audio|video)\/[a-zA-Z0-9.+-]+(?:;[^,]*)?,/.test(dataUrl)
    ) {
      res.status(400).json({ error: 'ملف الوسائط غير صالح أو تجاوز الحد الأقصى المسموح.' });
      return;
    }

    const mediaRef = journeyRef.collection('media').doc(mediaId);
    const existingMedia = await mediaRef.get();
    if (existingMedia.exists) {
      res.json({ ok: true, mediaId, alreadyExists: true });
      return;
    }

    const now = new Date().toISOString();
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.slice(0, 80) : '';
    const durationSec = Math.max(0, Math.min(3600, Math.round(Number(body.durationSec) || 0)));
    const caption = typeof body.caption === 'string' ? body.caption.trim().slice(0, 200) : '';

    const CHUNK_SIZE = 650000;
    if (dataUrl.length <= 700000) {
      await mediaRef.set({
        id: mediaId,
        journeyId,
        repId: me.id,
        kind,
        mimeType,
        durationSec,
        caption,
        chunkCount: 0,
        dataUrl,
        createdAt: now,
      });
    } else {
      const chunks: string[] = [];
      for (let i = 0; i < dataUrl.length; i += CHUNK_SIZE) {
        chunks.push(dataUrl.slice(i, i + CHUNK_SIZE));
      }
      await mediaRef.set({
        id: mediaId,
        journeyId,
        repId: me.id,
        kind,
        mimeType,
        durationSec,
        caption,
        chunkCount: chunks.length,
        dataUrl: '',
        createdAt: now,
      });
      const batch = db.batch();
      chunks.forEach((chunkData, idx) => {
        const chunkRef = mediaRef.collection('chunks').doc(String(idx).padStart(4, '0'));
        batch.set(chunkRef, { index: idx, data: chunkData });
      });
      await batch.commit();
    }

    res.status(201).json({ ok: true, mediaId });
  })
);

app.get(
  '/api/journeys/:id/media/:mediaId',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const mediaId = String(req.params.mediaId || '').trim();
    const db = getDb();

    // Handle legacy visit_report media transparently
    if (mediaId.startsWith('legacy_')) {
      const legSnap = await db.collection('visit_reports').doc(journeyId).get();
      if (!legSnap.exists) {
        res.status(404).json({ error: 'التقرير غير موجود.' });
        return;
      }
      const leg = legSnap.data() as VisitReportDoc;
      const allowed =
        me.role === 'admin' ||
        leg.repId === me.id ||
        (me.role === 'supervisor' && leg.supervisorId === me.id) ||
        (me.role === 'accountant' && leg.accountantId === me.id);
      if (!allowed) {
        res.status(403).json({ error: 'غير مصرح.' });
        return;
      }
      if (mediaId === 'legacy_voice_primary') {
        const vSnap = await db
          .collection('visit_reports')
          .doc(journeyId)
          .collection('voice_notes')
          .doc('primary')
          .get();
        if (!vSnap.exists) {
          res.status(404).json({ error: 'الملف الصوتي غير موجود.' });
          return;
        }
        const v = vSnap.data() || {};
        res.json({
          mediaId,
          kind: 'voice',
          mimeType: String(v.mimeType || 'audio/webm'),
          durationSec: Number(v.durationSec) || 0,
          caption: 'تسجيل صوتي',
          dataUrl: String(v.dataUrl || ''),
        });
        return;
      }
      if (mediaId.startsWith('legacy_photo_')) {
        const idx = Number(mediaId.replace('legacy_photo_', '')) || 0;
        const pSnap = await db
          .collection('visit_reports')
          .doc(journeyId)
          .collection('photos')
          .get();
        const pDoc = pSnap.docs[idx];
        if (!pDoc) {
          res.status(404).json({ error: 'الصورة غير موجودة.' });
          return;
        }
        const p = pDoc.data() || {};
        res.json({
          mediaId,
          kind: 'photo',
          mimeType: 'image/jpeg',
          durationSec: 0,
          caption: String(p.caption || ''),
          dataUrl: String(p.dataUrl || ''),
        });
        return;
      }
    }

    const journeySnap = await db.collection('journeys').doc(journeyId).get();
    if (!journeySnap.exists) {
      res.status(404).json({ error: 'الرحلة غير موجودة.' });
      return;
    }
    const j = journeySnap.data() as JourneyDoc;
    const allowed =
      me.role === 'admin' ||
      j.repId === me.id ||
      (me.role === 'supervisor' && j.supervisorId === me.id) ||
      (me.role === 'accountant' && j.accountantId === me.id);
    if (!allowed) {
      res.status(403).json({ error: 'غير مصرح بالوصول إلى وسائط هذه الرحلة.' });
      return;
    }

    const mediaRef = db.collection('journeys').doc(journeyId).collection('media').doc(mediaId);
    const mediaSnap = await mediaRef.get();
    if (!mediaSnap.exists) {
      res.status(404).json({ error: 'ملف الوسائط غير موجود.' });
      return;
    }
    const mData = mediaSnap.data() || {};
    let fullDataUrl = String(mData.dataUrl || '');
    const chunkCount = Number(mData.chunkCount) || 0;
    if (chunkCount > 0) {
      const chunksSnap = await mediaRef.collection('chunks').get();
      const sorted = chunksSnap.docs
        .map((c) => ({ index: Number(c.data()?.index) || 0, data: String(c.data()?.data || '') }))
        .sort((a, b) => a.index - b.index);
      fullDataUrl = sorted.map((c) => c.data).join('');
    }

    res.json({
      mediaId,
      kind: String(mData.kind || 'voice'),
      mimeType: String(mData.mimeType || ''),
      durationSec: Number(mData.durationSec) || 0,
      caption: String(mData.caption || ''),
      dataUrl: fullDataUrl,
    });
  })
);

app.patch(
  '/api/journeys/:id/review',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const db = getDb();

    const jRef = db.collection('journeys').doc(journeyId);
    const jSnap = await jRef.get();
    const targetRef = jSnap.exists ? jRef : db.collection('visit_reports').doc(journeyId);
    const targetSnap = jSnap.exists ? jSnap : await targetRef.get();

    if (!targetSnap.exists) {
      res.status(404).json({ error: 'الرحلة غير موجودة.' });
      return;
    }
    const docData = targetSnap.data() as {
      repId: string;
      supervisorId?: string | null;
      tripCode?: string;
      clientName?: string;
    };

    const allowed =
      me.role === 'admin' || (me.role === 'supervisor' && docData.supervisorId === me.id);
    if (!allowed) {
      res.status(403).json({ error: 'يمكن للمشرف المسؤول أو مدير النظام فقط مراجعة هذه الرحلة.' });
      return;
    }

    const reviewStatus: 'pending' | 'approved' =
      req.body?.reviewStatus === 'approved' ? 'approved' : 'pending';
    const supervisorNotes =
      typeof req.body?.supervisorNotes === 'string'
        ? req.body.supervisorNotes.trim().slice(0, 1000)
        : '';
    const now = new Date().toISOString();

    await targetRef.update({
      reviewStatus,
      supervisorNotes,
      reviewedBy: me.fullName,
      reviewedAtIso: now,
      updatedAt: now,
    });

    const label = docData.tripCode || docData.clientName || journeyId.slice(-6);
    const statusAr =
      reviewStatus === 'approved' ? 'تم اعتماد الرحلة' : 'الرحلة بانتظار المراجعة';
    await addNotification(
      db,
      docData.repId,
      `${statusAr}: ${label}`,
      supervisorNotes
        ? `ملاحظة ${me.fullName}: ${supervisorNotes}`
        : `تمت مراجعة الرحلة بواسطة ${me.fullName}.`,
      'journey_reviewed',
      journeyId
    );

    res.json({ ok: true });
  })
);

app.post(
  '/api/journeys/:id/edit-request',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const db = getDb();

    const jRef = db.collection('journeys').doc(journeyId);
    const jSnap = await jRef.get();
    if (!jSnap.exists) {
      res.status(404).json({ error: 'الرحلة غير موجودة أو هي تقرير قديم غير قابل للتعديل.' });
      return;
    }
    const j = jSnap.data() as JourneyDoc;
    if (j.repId !== me.id) {
      res.status(403).json({ error: 'يمكن فقط لصاحب الرحلة إرسال طلب تعديل.' });
      return;
    }

    const note =
      typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
    const now = new Date().toISOString();

    await jRef.update({
      editApprovalStatus: 'requested',
      editRequestNote: note,
      editRequestedAtIso: now,
      editApprovedBy: '',
      editApprovedAtIso: '',
      editApprovalNote: '',
      updatedAt: now,
    });

    const targetAccountantId = j.accountantId || me.accountantId || null;
    if (targetAccountantId && targetAccountantId !== me.id) {
      await addNotification(
        db,
        targetAccountantId,
        `طلب تعديل رحلة (${j.tripCode})`,
        `طلب المندوب ${me.fullName} الموافقة على تعديل الرحلة (${j.tripCode})${
          note ? `: ${note}` : '.'
        }`,
        'journey_edit_request',
        journeyId
      );
    } else {
      const adminsSnap = await db.collection('users').where('role', '==', 'admin').get();
      await Promise.all(
        adminsSnap.docs.map((adm) =>
          addNotification(
            db,
            adm.id,
            `طلب تعديل رحلة (${j.tripCode})`,
            `طلب المندوب ${me.fullName} الموافقة على تعديل الرحلة (${j.tripCode}) (لا يوجد محاسب مشرف مرتبط)${
              note ? `: ${note}` : '.'
            }`,
            'journey_edit_request',
            journeyId
          )
        )
      );
    }

    res.json({ ok: true });
  })
);

app.patch(
  '/api/journeys/:id/edit-request',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const db = getDb();

    const jRef = db.collection('journeys').doc(journeyId);
    const jSnap = await jRef.get();
    if (!jSnap.exists) {
      res.status(404).json({ error: 'الرحلة غير موجودة.' });
      return;
    }
    const j = jSnap.data() as JourneyDoc;

    const allowed =
      me.role === 'admin' || (me.role === 'accountant' && j.accountantId === me.id);
    if (!allowed) {
      res.status(403).json({
        error: 'فقط المحاسب المشرف المرتبط أو مدير النظام يمكنه الموافقة على طلب التعديل.',
      });
      return;
    }

    const decision: 'approved' | 'rejected' =
      req.body?.decision === 'approved' ? 'approved' : 'rejected';
    const note =
      typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';
    const now = new Date().toISOString();

    await jRef.update({
      editApprovalStatus: decision,
      editApprovedBy: me.fullName,
      editApprovedAtIso: now,
      editApprovalNote: note,
      updatedAt: now,
    });

    const title =
      decision === 'approved'
        ? `تمت الموافقة على تعديل الرحلة (${j.tripCode})`
        : `تم رفض طلب تعديل الرحلة (${j.tripCode})`;
    const bodyText =
      decision === 'approved'
        ? `وافق ${me.fullName} على طلب تعديل رحلتك (${j.tripCode}). يمكنك الدخول الآن وتعديل البيانات وحفظها.${
            note ? ` ملاحظة: ${note}` : ''
          }`
        : `تم رفض طلب تعديل رحلتك (${j.tripCode}) من قبل ${me.fullName}.${
            note ? ` السبب: ${note}` : ''
          }`;

    await addNotification(db, j.repId, title, bodyText, 'journey_edit_response', journeyId);

    res.json({ ok: true });
  })
);

app.patch(
  '/api/journeys/:id',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const db = getDb();

    const jRef = db.collection('journeys').doc(journeyId);
    const jSnap = await jRef.get();
    if (!jSnap.exists) {
      res.status(404).json({ error: 'الرحلة غير موجودة أو هي تقرير قديم غير قابل للتعديل.' });
      return;
    }
    const existing = jSnap.data() as JourneyDoc;
    const isApprovedRep = existing.repId === me.id && existing.editApprovalStatus === 'approved';
    const allowed = me.role === 'admin' || isApprovedRep;

    if (!allowed) {
      res.status(403).json({
        error: 'لا يمكن تعديل الرحلة قبل الحصول على موافقة المحاسب المشرف المرتبط.',
      });
      return;
    }

    const body = req.body || {};
    const governorate =
      typeof body.governorate === 'string' && body.governorate.trim()
        ? body.governorate.trim().slice(0, 40)
        : existing.governorate || 'دمشق';

    const existingEventsMap = new Map<string, JourneyEventDoc>();
    for (const ev of Array.isArray(existing.events) ? existing.events : []) {
      existingEventsMap.set(ev.id, ev);
    }

    const validEventTypes = [
      'idle_stop',
      'active_movement',
      'marketing_task',
      'service',
      'personal_movement',
    ] as const;
    const validTxTypes = ['cash_sale', 'credit_sale', 'cash_receipt'] as const;
    const validServiceTypes = ['transfer', 'conversion', 'maintenance', 'other'] as const;

    const rawEvents = Array.isArray(body.events)
      ? body.events.slice(0, 120)
      : Array.isArray(existing.events)
      ? existing.events
      : [];

    const events: JourneyEventDoc[] = [];
    let audioCount = (existing.startVoiceMedia ? 1 : 0) + (existing.endVoiceMedia ? 1 : 0);
    let photoCount = 0;
    let videoCount = 0;
    let gpsCount = (existing.startPoint?.hasGps ? 1 : 0) + (existing.endPoint?.hasGps ? 1 : 0);

    for (const rawEv of rawEvents) {
      if (!rawEv || typeof rawEv !== 'object') continue;
      const evObj = rawEv as Record<string, unknown>;
      const evId =
        typeof evObj.id === 'string'
          ? evObj.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100)
          : `evt_${events.length + 1}`;
      const prev = existingEventsMap.get(evId);

      const evType = validEventTypes.includes(evObj.type as (typeof validEventTypes)[number])
        ? (evObj.type as JourneyEventDoc['type'])
        : prev?.type || 'idle_stop';

      const gps = sanitizeGpsPoint(evObj, prev?.timestampIso || existing.startedAtIso);
      if (gps.hasGps) gpsCount += 1;

      const voiceMedia = prev?.voiceMedia ?? sanitizeMediaRef(evObj.voiceMedia, 'voice');
      if (voiceMedia) audioCount += 1;

      const photoMedia = prev?.photoMedia || [];
      photoCount += photoMedia.length;

      const videoMedia = prev?.videoMedia ?? sanitizeMediaRef(evObj.videoMedia, 'video');
      if (videoMedia) videoCount += 1;

      const rawTx = Array.isArray(evObj.transactions) ? evObj.transactions.slice(0, 5) : [];
      const transactions: NonNullable<JourneyEventDoc['transactions']> = [];
      for (const t of rawTx) {
        if (!t || typeof t !== 'object') continue;
        const tObj = t as Record<string, unknown>;
        if (!validTxTypes.includes(tObj.type as (typeof validTxTypes)[number])) continue;
        const currency = tObj.currency === 'USD' ? 'USD' : 'SYP';
        const amt = Math.max(0, Math.min(1000000000, Number(tObj.amount) || 0));
        transactions.push({
          type: tObj.type as 'cash_sale' | 'credit_sale' | 'cash_receipt',
          amount: currency === 'USD' ? Math.round(amt * 100) / 100 : Math.round(amt),
          currency,
        });
      }

      const serviceType = validServiceTypes.includes(
        evObj.serviceType as (typeof validServiceTypes)[number]
      )
        ? (evObj.serviceType as JourneyEventDoc['serviceType'])
        : prev?.serviceType;

      events.push({
        id: evId,
        type: evType,
        timestampIso: gps.timestampIso,
        hasGps: gps.hasGps,
        gpsLat: gps.gpsLat,
        gpsLng: gps.gpsLng,
        gpsAccuracy: gps.gpsAccuracy,
        notes: typeof evObj.notes === 'string' ? evObj.notes.trim().slice(0, 1500) : '',
        ...(typeof evObj.clientId === 'string' && evObj.clientId
          ? { clientId: evObj.clientId.slice(0, 128) }
          : {}),
        ...(typeof evObj.clientAccountCode === 'string' && evObj.clientAccountCode
          ? { clientAccountCode: evObj.clientAccountCode.trim().slice(0, 60) }
          : {}),
        ...(typeof evObj.clientName === 'string' && evObj.clientName
          ? { clientName: evObj.clientName.trim().slice(0, 120) }
          : {}),
        ...(typeof evObj.clientType === 'string' && evObj.clientType
          ? { clientType: evObj.clientType.trim().slice(0, 40) }
          : {}),
        ...(typeof evObj.clientTypeCustom === 'string' && evObj.clientTypeCustom
          ? { clientTypeCustom: evObj.clientTypeCustom.trim().slice(0, 60) }
          : {}),
        ...(typeof evObj.clientPhone === 'string' && evObj.clientPhone
          ? { clientPhone: evObj.clientPhone.trim().slice(0, 30) }
          : {}),
        ...(typeof evObj.governorate === 'string' && evObj.governorate
          ? { governorate: evObj.governorate.trim().slice(0, 40) }
          : {}),
        ...(typeof evObj.area === 'string' && evObj.area
          ? { area: evObj.area.trim().slice(0, 140) }
          : {}),
        ...(transactions.length > 0 ? { transactions } : {}),
        ...(serviceType ? { serviceType } : {}),
        ...(typeof evObj.serviceTypeCustom === 'string' && evObj.serviceTypeCustom
          ? { serviceTypeCustom: evObj.serviceTypeCustom.trim().slice(0, 100) }
          : {}),
        voiceMedia,
        photoMedia,
        videoMedia,
      });
    }

    const now = new Date().toISOString();
    await jRef.update({
      governorate,
      events,
      eventCount: events.length,
      audioCount,
      photoCount,
      videoCount,
      gpsCount,
      reviewStatus: 'pending',
      editApprovalStatus: 'none',
      updatedAt: now,
    });

    const notifyTargets = new Set<string>();
    if (existing.supervisorId && existing.supervisorId !== me.id) {
      notifyTargets.add(existing.supervisorId);
    }
    if (existing.accountantId && existing.accountantId !== me.id) {
      notifyTargets.add(existing.accountantId);
    }
    for (const targetUid of notifyTargets) {
      await addNotification(
        db,
        targetUid,
        `تم تعديل الرحلة (${existing.tripCode})`,
        `قام ${me.fullName} بتحديث بيانات الرحلة (${existing.tripCode}) بعد الموافقة على التعديل.`,
        'journey_updated',
        journeyId
      );
    }

    const updatedSnap = await jRef.get();
    const staffNameMap = new Map<string, string>();
    const updatedDoc = updatedSnap.data() as JourneyDoc;
    if (updatedDoc.supervisorId) await resolveUserName(db, updatedDoc.supervisorId, staffNameMap);
    if (updatedDoc.accountantId) await resolveUserName(db, updatedDoc.accountantId, staffNameMap);

    res.json({ ok: true, journey: mapJourneyDoc(updatedDoc, staffNameMap) });
  })
);

app.delete(
  '/api/journeys/:id',
  requireAuth,
  requireActive,
  asyncHandler(async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const journeyId = String(req.params.id || '').trim();
    const db = getDb();

    const jRef = db.collection('journeys').doc(journeyId);
    const jSnap = await jRef.get();

    if (jSnap.exists) {
      const j = jSnap.data() as JourneyDoc;
      const allowed =
        me.role === 'admin' ||
        (me.role === 'supervisor' && j.supervisorId === me.id) ||
        (j.repId === me.id && j.reviewStatus === 'pending');
      if (!allowed) {
        res.status(403).json({ error: 'لا تملك صلاحية حذف هذه الرحلة.' });
        return;
      }

      const mediaSnap = await jRef.collection('media').get();
      for (const mDoc of mediaSnap.docs) {
        const chunksSnap = await mDoc.ref.collection('chunks').get();
        if (!chunksSnap.empty) {
          const cBatch = db.batch();
          for (const cDoc of chunksSnap.docs) {
            cBatch.delete(cDoc.ref);
          }
          await cBatch.commit();
        }
        await mDoc.ref.delete();
      }
      await jRef.delete();
      res.json({ ok: true });
      return;
    }

    const rRef = db.collection('visit_reports').doc(journeyId);
    const rSnap = await rRef.get();
    if (!rSnap.exists) {
      res.status(404).json({ error: 'الرحلة غير موجودة.' });
      return;
    }
    const r = rSnap.data() as VisitReportDoc;
    const allowed =
      me.role === 'admin' ||
      (me.role === 'supervisor' && r.supervisorId === me.id) ||
      (r.repId === me.id && r.reviewStatus === 'pending');
    if (!allowed) {
      res.status(403).json({ error: 'لا تملك صلاحية حذف هذا التقرير.' });
      return;
    }
    const [photosSnap, voiceSnap] = await Promise.all([
      rRef.collection('photos').get(),
      rRef.collection('voice_notes').get(),
    ]);
    const batch = db.batch();
    for (const pDoc of photosSnap.docs) batch.delete(pDoc.ref);
    for (const vDoc of voiceSnap.docs) batch.delete(vDoc.ref);
    batch.delete(rRef);
    await batch.commit();
    res.json({ ok: true });
  })
);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'نقطة الاتصال المطلوبة غير موجودة.' });
});

app.use('/api', (err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  console.error('API request error:', req.method, req.originalUrl, err);
  const message = err instanceof Error ? err.message : String(err);

  if (message === 'FIREBASE_SERVICE_ACCOUNT_MISSING') {
    res.status(500).json({
      error: 'لم يتم إضافة مفتاح خدمة Firebase في متغيرات البيئة (FIREBASE_SERVICE_ACCOUNT_JSON).',
    });
    return;
  }
  if (message === 'FIREBASE_SERVICE_ACCOUNT_INVALID') {
    res.status(500).json({
      error: 'صيغة متغير FIREBASE_SERVICE_ACCOUNT_JSON غير صالحة (يجب أن يكون JSON صحيحاً).',
    });
    return;
  }
  if (message === 'FIREBASE_CONFIG_MISSING') {
    res.status(500).json({
      error: 'تعذر قراءة إعدادات مشروع Firebase (firebase-applet-config.json).',
    });
    return;
  }
  if (
    message.includes('PERMISSION_DENIED') ||
    message.includes('Could not load the default credentials') ||
    (err as { code?: number })?.code === 7
  ) {
    res.status(500).json({
      error:
        'تعذر الوصول إلى قاعدة بيانات Firestore بسبب نقص صلاحيات الحساب (IAM roles/datastore.user) أو بيانات الاتصال.',
    });
    return;
  }

  const status =
    typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: number })?.statusCode === 'number'
      ? (err as { statusCode: number }).statusCode
      : 500;
  if (status === 413) {
    res.status(413).json({ error: 'حجم البيانات المرسلة كبير جداً.' });
    return;
  }
  if (status === 400 && err instanceof SyntaxError) {
    res.status(400).json({ error: 'صيغة البيانات المرسلة غير صالحة.' });
    return;
  }

  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: 'حدث خطأ أثناء معالجة الطلب في الخادم، يرجى المحاولة مرة أخرى.',
  });
});

export { app };
export default app;
