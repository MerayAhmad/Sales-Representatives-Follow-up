import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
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
  repId: string;
  repName: string;
  supervisorId: string | null;
  accountantId: string | null;
  clientName: string;
  clientType: 'doctor' | 'breeder' | 'pharmacy';
  clientPhone: string;
  governorate: string;
  area: string;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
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
  const name = snap.exists ? String(snap.data()?.fullName || '') : '';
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
app.use(express.json({ limit: '4mb' }));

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
    const [usersSnap, reportsSnap, clientsSnap] = await Promise.all([
      db.collection('users').get(),
      db.collection('visit_reports').get(),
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
    for (const rDoc of reportsSnap.docs) {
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
      supervisorName: u.supervisorId ? staffNameMap.get(u.supervisorId) || '' : '',
      accountantId: u.accountantId || null,
      accountantName: u.accountantId ? staffNameMap.get(u.accountantId) || '' : '',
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
      username: target.username,
      fullName: nextFullName,
      phone: nextPhone,
      governorate: nextGov,
      territory: nextTerritory,
      role: nextRole,
      status: nextStatus,
      supervisorId: nextSupervisorId,
      accountantId: nextAccountantId,
      updatedAt: now,
    };

    await targetRef.update(updates);

    // If rep's supervisor or accountant changed, sync across their reports and clients
    const supChanged = nextRole === 'rep' && nextSupervisorId !== (target.supervisorId || null);
    const accChanged = nextRole === 'rep' && nextAccountantId !== (target.accountantId || null);
    if (supChanged || accChanged) {
      const [repReportsSnap, repClientsSnap] = await Promise.all([
        db.collection('visit_reports').where('repId', '==', target.id).get(),
        db.collection('clients').where('repId', '==', target.id).get(),
      ]);

      const batch = db.batch();
      let hasUpdates = false;
      for (const rDoc of repReportsSnap.docs) {
        const patch: Record<string, unknown> = {};
        if (supChanged && (rDoc.data()?.supervisorId || null) !== nextSupervisorId) {
          patch.supervisorId = nextSupervisorId;
        }
        if (accChanged && (rDoc.data()?.accountantId || null) !== nextAccountantId) {
          patch.accountantId = nextAccountantId;
        }
        if (Object.keys(patch).length > 0) {
          patch.updatedAt = now;
          batch.update(rDoc.ref, patch);
          hasUpdates = true;
        }
      }
      for (const cDoc of repClientsSnap.docs) {
        const patch: Record<string, unknown> = {};
        if (supChanged && (cDoc.data()?.supervisorId || null) !== nextSupervisorId) {
          patch.supervisorId = nextSupervisorId;
        }
        if (accChanged && (cDoc.data()?.accountantId || null) !== nextAccountantId) {
          patch.accountantId = nextAccountantId;
        }
        if (Object.keys(patch).length > 0) {
          patch.updatedAt = now;
          batch.update(cDoc.ref, patch);
          hasUpdates = true;
        }
      }
      if (hasUpdates) {
        await batch.commit();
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
    }

    const updatedUser: UserDoc = { ...target, ...updates };
    res.json({ user: await hydrateUser(db, updatedUser) });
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
  const clientType =
    rawType === 'doctor' || rawType === 'breeder' || rawType === 'pharmacy'
      ? rawType
      : rawType === 'vet_clinic'
      ? 'doctor'
      : rawType === 'poultry_farm' || rawType === 'livestock_farm'
      ? 'breeder'
      : 'pharmacy';

  return {
    id: docId,
    repId: String(c.repId || ''),
    repName: String(c.repName || ''),
    supervisorId,
    supervisorName: supervisorId ? staffNameMap.get(supervisorId) || '' : '',
    accountantId,
    accountantName: accountantId ? staffNameMap.get(accountantId) || '' : '',
    clientName: String(c.clientName || ''),
    clientType,
    clientPhone: String(c.clientPhone || ''),
    governorate: String(c.governorate || 'دمشق'),
    area: String(c.area || ''),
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
    const clientName =
      typeof body.clientName === 'string' ? body.clientName.trim().slice(0, 120) : '';
    const governorate =
      typeof body.governorate === 'string' && body.governorate.trim()
        ? body.governorate.trim().slice(0, 40)
        : me.governorate;

    if (!clientId || clientName.length < 2) {
      res.status(400).json({ error: 'اسم العميل ومعرّف العميل مطلوبان (حرفان على الأقل).' });
      return;
    }

    const validTypes = ['doctor', 'breeder', 'pharmacy'] as const;
    const clientType = validTypes.includes(body.clientType) ? body.clientType : 'pharmacy';
    const clientPhone =
      typeof body.clientPhone === 'string' ? body.clientPhone.trim().slice(0, 30) : '';
    const area = typeof body.area === 'string' ? body.area.trim().slice(0, 100) : '';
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
      // Permanent basic client info is immutable once created
      res.json({
        ok: true,
        alreadyExists: true,
        client: mapClientDoc(existingData, existingSnap.id, new Map()),
      });
      return;
    }

    const clientDoc: ClientDoc = {
      id: clientId,
      repId: me.id,
      repName: me.fullName,
      supervisorId: assignedSupervisorId,
      accountantId: assignedAccountantId,
      clientName,
      clientType,
      clientPhone,
      governorate,
      area,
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
