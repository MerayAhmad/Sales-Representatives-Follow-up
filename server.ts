import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral in-memory fallback signing key if SESSION_SECRET is unset (never hardcoded)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const DATA_DIR = path.resolve(import.meta.dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(path.join(DATA_DIR, 'akbaytara.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    governorate TEXT NOT NULL,
    territory TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('admin', 'supervisor', 'rep')),
    status TEXT NOT NULL CHECK(status IN ('pending', 'active', 'rejected', 'suspended')),
    supervisor_id TEXT DEFAULT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    type TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS visit_reports (
    id TEXT PRIMARY KEY,
    rep_id TEXT NOT NULL,
    rep_name TEXT NOT NULL,
    supervisor_id TEXT DEFAULT NULL,
    governorate TEXT NOT NULL,
    area TEXT NOT NULL DEFAULT '',
    client_name TEXT NOT NULL,
    client_type TEXT NOT NULL,
    client_phone TEXT NOT NULL DEFAULT '',
    visit_purpose TEXT NOT NULL,
    products_json TEXT NOT NULL DEFAULT '[]',
    stock_availability TEXT NOT NULL,
    order_value_syp INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    has_gps INTEGER NOT NULL DEFAULT 0,
    gps_lat REAL NOT NULL DEFAULT 0,
    gps_lng REAL NOT NULL DEFAULT 0,
    gps_accuracy REAL NOT NULL DEFAULT 0,
    photo_count INTEGER NOT NULL DEFAULT 0,
    visited_at_iso TEXT NOT NULL,
    review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending', 'approved', 'follow_up')),
    supervisor_notes TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT NOT NULL DEFAULT '',
    reviewed_at_iso TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS visit_photos (
    id TEXT PRIMARY KEY,
    report_id TEXT NOT NULL,
    rep_id TEXT NOT NULL,
    data_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);
  CREATE INDEX IF NOT EXISTS idx_users_supervisor ON users(supervisor_id);
  CREATE INDEX IF NOT EXISTS idx_reports_rep ON visit_reports(rep_id);
  CREATE INDEX IF NOT EXISTS idx_reports_sup ON visit_reports(supervisor_id);
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
  CREATE INDEX IF NOT EXISTS idx_photos_report ON visit_photos(report_id);
`);

type UserRole = 'admin' | 'supervisor' | 'rep';
type AccountStatus = 'pending' | 'active' | 'rejected' | 'suspended';

interface DbUserRow {
  id: string;
  username: string;
  password_hash: string;
  full_name: string;
  phone: string;
  email: string;
  governorate: string;
  territory: string;
  role: UserRole;
  status: AccountStatus;
  supervisor_id: string | null;
  supervisor_name?: string | null;
  created_at: string;
  updated_at: string;
}

interface AuthedRequest extends Request {
  authUser?: DbUserRow;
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
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function signToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      iat: Date.now(),
      exp: Date.now() + 1000 * 60 * 60 * 24 * 14, // 14 days
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): { sub: string } | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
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

function toSafeUser(row: DbUserRow) {
  let supervisorName = row.supervisor_name || '';
  if (!supervisorName && row.supervisor_id) {
    const sup = db
      .prepare('SELECT full_name FROM users WHERE id = ?')
      .get(row.supervisor_id) as { full_name?: string } | undefined;
    supervisorName = sup?.full_name || '';
  }
  const unreadRow = db
    .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(row.id) as { cnt: number } | undefined;

  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    governorate: row.governorate,
    territory: row.territory,
    role: row.role,
    status: row.status,
    supervisorId: row.supervisor_id || null,
    supervisorName,
    unreadNotifications: unreadRow?.cnt || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function addNotification(userId: string, title: string, body: string, type: string) {
  const id = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO notifications (id, user_id, title, body, type, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  ).run(id, userId, title.slice(0, 140), body.slice(0, 500), type, now);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifyToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.' });
    return;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(decoded.sub) as
    | DbUserRow
    | undefined;
  if (!user) {
    res.status(401).json({ error: 'الحساب غير موجود.' });
    return;
  }
  req.authUser = user;
  next();
}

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

// Sync optional env-configured System Admin if provided in process.env
function syncEnvAdminIfConfigured() {
  const envUser = normalizeUsername(process.env.ADMIN_USERNAME || 'admin');
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!envPass) return;

  const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(envUser) as
    | DbUserRow
    | undefined;
  const now = new Date().toISOString();
  const hash = hashPassword(envPass);
  if (!existing) {
    const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    db.prepare(
      `INSERT INTO users (id, username, password_hash, full_name, phone, email, governorate, territory, role, status, supervisor_id, created_at, updated_at)
       VALUES (?, ?, ?, 'مدير النظام', '', '', 'دمشق', 'الإدارة العامة', 'admin', 'active', NULL, ?, ?)`
    ).run(id, envUser, hash, now, now);
  } else if (existing.role === 'admin') {
    db.prepare(
      'UPDATE users SET password_hash = ?, status = ?, updated_at = ? WHERE id = ?'
    ).run(hash, 'active', now, existing.id);
  }
}

syncEnvAdminIfConfigured();

const app = express();
app.use(express.json({ limit: '3mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/auth/bootstrap-status', (_req, res) => {
  const adminRow = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { id: string } | undefined;
  const envAdminConfigured = Boolean((process.env.ADMIN_PASSWORD || '').trim());
  res.json({
    adminExists: Boolean(adminRow),
    envAdminConfigured,
  });
});

app.post('/api/auth/bootstrap-admin', (req, res) => {
  const envAdminConfigured = Boolean((process.env.ADMIN_PASSWORD || '').trim());
  const existingAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { id: string } | undefined;

  if (existingAdmin || envAdminConfigured) {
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

  const dup = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (dup) {
    res.status(409).json({ error: 'اسم المستخدم مستخدم مسبقاً.' });
    return;
  }

  const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (id, username, password_hash, full_name, phone, email, governorate, territory, role, status, supervisor_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'دمشق', 'الإدارة العامة', 'admin', 'active', NULL, ?, ?)`
  ).run(id, username, hashPassword(password), fullName, phone, email, now, now);

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as DbUserRow;
  res.status(201).json({
    token: signToken(created.id),
    user: toSafeUser(created),
  });
});

app.post('/api/auth/register', (req, res) => {
  const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
  const username = normalizeUsername(req.body?.username);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 30) : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 150) : '';
  const governorate =
    typeof req.body?.governorate === 'string' ? req.body.governorate.trim().slice(0, 40) : 'دمشق';
  const territory =
    typeof req.body?.territory === 'string' ? req.body.territory.trim().slice(0, 100) : '';
  const requestedRole = req.body?.role === 'supervisor' ? 'supervisor' : 'rep';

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

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    res.status(409).json({ error: 'اسم المستخدم مسجّل مسبقاً، اختر اسماً آخر.' });
    return;
  }

  const id = `${requestedRole === 'supervisor' ? 'sup' : 'rep'}_${crypto
    .randomUUID()
    .replace(/-/g, '')
    .slice(0, 14)}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, username, password_hash, full_name, phone, email, governorate, territory, role, status, supervisor_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`
  ).run(
    id,
    username,
    hashPassword(password),
    fullName,
    phone,
    email,
    governorate || 'دمشق',
    territory,
    requestedRole,
    now,
    now
  );

  // Notify System Admin(s) of new registration request
  const admins = db
    .prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active'")
    .all() as { id: string }[];
  const roleLabel = requestedRole === 'supervisor' ? 'مشرف مندوبين' : 'مندوب ميداني';
  for (const adm of admins) {
    addNotification(
      adm.id,
      `طلب انضمام جديد (${roleLabel})`,
      `قدّم ${fullName} (@${username}) من محافظة ${governorate} طلباً لتفعيل حساب ${roleLabel}.`,
      'registration_request'
    );
  }

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as DbUserRow;
  res.status(201).json({
    token: signToken(created.id),
    user: toSafeUser(created),
  });
});

app.post('/api/auth/login', (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
    | DbUserRow
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
    return;
  }

  res.json({
    token: signToken(user.id),
    user: toSafeUser(user),
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: toSafeUser(req.authUser!) });
});

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      'SELECT id, user_id, title, body, type, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30'
    )
    .all(req.authUser!.id);
  res.json({ notifications: rows });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.authUser!.id);
  res.json({ ok: true });
});

// --- Admin Endpoints ---
app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT u.*, s.full_name AS supervisor_name
       FROM users u
       LEFT JOIN users s ON u.supervisor_id = s.id
       ORDER BY
         CASE u.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
         u.created_at DESC`
    )
    .all() as unknown as DbUserRow[];

  const reportCounts = db
    .prepare('SELECT rep_id, COUNT(*) as cnt FROM visit_reports GROUP BY rep_id')
    .all() as { rep_id: string; cnt: number }[];
  const countMap = new Map(reportCounts.map((r) => [r.rep_id, r.cnt]));

  res.json({
    users: rows.map((u) => ({
      ...toSafeUser(u),
      reportCount: countMap.get(u.id) || 0,
    })),
  });
});

app.patch('/api/admin/profile', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const me = req.authUser!;
  const fullName =
    typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : me.full_name;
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
    const dup = db
      .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
      .get(username, me.id);
    if (dup) {
      res.status(409).json({ error: 'اسم المستخدم مستخدم من قبل حساب آخر.' });
      return;
    }
  }

  let nextPasswordHash = me.password_hash;
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

  if (newPassword) {
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون ٦ أحرف على الأقل.' });
      return;
    }
    if (!currentPassword || !verifyPassword(currentPassword, me.password_hash)) {
      res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
      return;
    }
    nextPasswordHash = hashPassword(newPassword);
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE users
     SET full_name = ?, username = ?, password_hash = ?, phone = ?, email = ?, governorate = ?, territory = ?, updated_at = ?
     WHERE id = ?`
  ).run(fullName, username, nextPasswordHash, phone, email, governorate, territory, now, me.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(me.id) as unknown as DbUserRow;
  res.json({ user: toSafeUser(updated) });
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const targetId = String(req.params.id || '').trim();
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as
    | DbUserRow
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'الحساب المطلوب غير موجود.' });
    return;
  }

  const nextStatus: AccountStatus = ['pending', 'active', 'rejected', 'suspended'].includes(
    req.body?.status
  )
    ? req.body.status
    : target.status;

  const nextRole: UserRole =
    target.role === 'admin'
      ? 'admin'
      : req.body?.role === 'supervisor' || req.body?.role === 'rep'
      ? req.body.role
      : target.role;

  const nextGov =
    typeof req.body?.governorate === 'string' && req.body.governorate.trim()
      ? req.body.governorate.trim().slice(0, 40)
      : target.governorate;
  const nextTerritory =
    typeof req.body?.territory === 'string'
      ? req.body.territory.trim().slice(0, 100)
      : target.territory;
  const nextFullName =
    typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2
      ? req.body.fullName.trim().slice(0, 100)
      : target.full_name;
  const nextPhone =
    typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 30) : target.phone;

  let nextSupervisorId: string | null = target.supervisor_id;
  if (nextRole !== 'rep') {
    nextSupervisorId = null;
  } else if (req.body?.supervisorId !== undefined) {
    const rawSup = req.body.supervisorId;
    if (!rawSup) {
      nextSupervisorId = null;
    } else {
      const supRow = db
        .prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'supervisor'")
        .get(String(rawSup)) as { id: string; full_name: string } | undefined;
      if (!supRow) {
        res.status(400).json({ error: 'المشرف المحدد غير صالح.' });
        return;
      }
      nextSupervisorId = supRow.id;
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE users
     SET full_name = ?, phone = ?, governorate = ?, territory = ?, role = ?, status = ?, supervisor_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextFullName,
    nextPhone,
    nextGov,
    nextTerritory,
    nextRole,
    nextStatus,
    nextSupervisorId,
    now,
    target.id
  );

  // If rep was linked to a supervisor, route any previously unassigned reports from this rep to that supervisor
  if (nextRole === 'rep' && nextSupervisorId && nextSupervisorId !== target.supervisor_id) {
    db.prepare(
      'UPDATE visit_reports SET supervisor_id = ?, updated_at = ? WHERE rep_id = ? AND (supervisor_id IS NULL OR supervisor_id = ?)'
    ).run(nextSupervisorId, now, target.id, target.supervisor_id || '');
  }

  // Send real-time notification on status change or supervisor assignment
  if (target.status !== 'active' && nextStatus === 'active') {
    const supInfo = nextSupervisorId
      ? (db.prepare('SELECT full_name FROM users WHERE id = ?').get(nextSupervisorId) as
          | { full_name: string }
          | undefined)
      : undefined;
    const extra = supInfo ? ` وتم ربطك بالمشرف: ${supInfo.full_name}.` : '';
    addNotification(
      target.id,
      'تم تفعيل حسابك بنجاح',
      `وافق مدير النظام على تفعيل حسابك في أكبيطرة الميداني${extra} يمكنك الآن استخدام التطبيق بالكامل.`,
      'account_approved'
    );
  } else if (target.status !== 'rejected' && nextStatus === 'rejected') {
    addNotification(
      target.id,
      'تعذر قبول طلب التفعيل',
      'لم يتم قبول طلب إنشاء الحساب حالياً من قبل مدير النظام. يرجى مراجعة الإدارة.',
      'account_rejected'
    );
  } else if (
    nextRole === 'rep' &&
    nextSupervisorId &&
    nextSupervisorId !== target.supervisor_id
  ) {
    const supInfo = db.prepare('SELECT full_name FROM users WHERE id = ?').get(nextSupervisorId) as
      | { full_name: string }
      | undefined;
    if (supInfo) {
      addNotification(
        target.id,
        'تم تعيين المشرف المسؤول',
        `تم ربط حسابك بالمشرف: ${supInfo.full_name}. ستصل جميع تقارير زياراتك إليه مباشرة.`,
        'supervisor_assigned'
      );
    }
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as unknown as DbUserRow;
  res.json({ user: toSafeUser(updated) });
});

// --- Supervisor Team Endpoint ---
app.get('/api/supervisor/team', requireAuth, requireActive, (req: AuthedRequest, res) => {
  const me = req.authUser!;
  if (me.role !== 'supervisor' && me.role !== 'admin') {
    res.status(403).json({ error: 'غير مصرح بعرض بيانات الفريق.' });
    return;
  }

  const rows =
    me.role === 'admin'
      ? (db
          .prepare(
            `SELECT u.*, s.full_name AS supervisor_name
             FROM users u
             LEFT JOIN users s ON u.supervisor_id = s.id
             WHERE u.role IN ('rep', 'supervisor')
             ORDER BY u.full_name ASC`
          )
          .all() as unknown as DbUserRow[])
      : (db
          .prepare(
            `SELECT u.*, s.full_name AS supervisor_name
             FROM users u
             LEFT JOIN users s ON u.supervisor_id = s.id
             WHERE u.role = 'rep' AND u.supervisor_id = ?
             ORDER BY u.full_name ASC`
          )
          .all(me.id) as unknown as DbUserRow[]);

  res.json({ team: rows.map(toSafeUser) });
});

// --- Visit Reports Endpoints ---
function mapReportRow(row: Record<string, unknown>) {
  let products: string[] = [];
  try {
    products = JSON.parse(String(row.products_json || '[]'));
  } catch {
    products = [];
  }
  return {
    id: String(row.id),
    clientReportId: String(row.id),
    repId: String(row.rep_id),
    repName: String(row.rep_name),
    supervisorId: row.supervisor_id ? String(row.supervisor_id) : null,
    supervisorName: row.supervisor_name ? String(row.supervisor_name) : '',
    governorate: String(row.governorate),
    area: String(row.area || ''),
    clientName: String(row.client_name),
    clientType: String(row.client_type),
    clientPhone: String(row.client_phone || ''),
    visitPurpose: String(row.visit_purpose),
    products,
    stockAvailability: String(row.stock_availability),
    orderValueSyp: Number(row.order_value_syp) || 0,
    notes: String(row.notes || ''),
    hasGps: Boolean(row.has_gps),
    gpsLat: Number(row.gps_lat) || 0,
    gpsLng: Number(row.gps_lng) || 0,
    gpsAccuracy: Number(row.gps_accuracy) || 0,
    photoCount: Number(row.photo_count) || 0,
    visitedAtIso: String(row.visited_at_iso),
    reviewStatus: String(row.review_status),
    supervisorNotes: String(row.supervisor_notes || ''),
    reviewedBy: String(row.reviewed_by || ''),
    reviewedAtIso: String(row.reviewed_at_iso || ''),
  };
}

app.get('/api/reports', requireAuth, requireActive, (req: AuthedRequest, res) => {
  const me = req.authUser!;
  const scope = req.query.scope === 'mine' ? 'mine' : 'role';
  let rows: Record<string, unknown>[];

  if (me.role === 'admin' && scope !== 'mine') {
    rows = db
      .prepare(
        `SELECT r.*, s.full_name AS supervisor_name
         FROM visit_reports r
         LEFT JOIN users s ON r.supervisor_id = s.id
         ORDER BY r.visited_at_iso DESC`
      )
      .all() as Record<string, unknown>[];
  } else if (me.role === 'supervisor' && scope !== 'mine') {
    // STRICT SCOPING: Supervisor only sees reports belonging to their assigned reps
    rows = db
      .prepare(
        `SELECT r.*, s.full_name AS supervisor_name
         FROM visit_reports r
         LEFT JOIN users s ON r.supervisor_id = s.id
         WHERE r.supervisor_id = ?
         ORDER BY r.visited_at_iso DESC`
      )
      .all(me.id) as Record<string, unknown>[];
  } else {
    rows = db
      .prepare(
        `SELECT r.*, s.full_name AS supervisor_name
         FROM visit_reports r
         LEFT JOIN users s ON r.supervisor_id = s.id
         WHERE r.rep_id = ?
         ORDER BY r.visited_at_iso DESC`
      )
      .all(me.id) as Record<string, unknown>[];
  }

  res.json({ reports: rows.map(mapReportRow) });
});

app.post('/api/reports/sync', requireAuth, requireActive, (req: AuthedRequest, res) => {
  const me = req.authUser!;
  const body = req.body || {};

  const clientReportId =
    typeof body.clientReportId === 'string'
      ? body.clientReportId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
      : '';
  const clientName =
    typeof body.clientName === 'string' ? body.clientName.trim().slice(0, 120) : '';
  const governorate =
    typeof body.governorate === 'string' ? body.governorate.trim().slice(0, 40) : me.governorate;

  if (!clientReportId || clientName.length < 2) {
    res.status(400).json({ error: 'بيانات التقرير غير مكتملة (معرّف التقرير واسم العميل مطلوبان).' });
    return;
  }

  const validClientTypes = [
    'vet_pharmacy',
    'poultry_farm',
    'livestock_farm',
    'vet_clinic',
    'distributor',
  ];
  const validPurposes = [
    'promotion',
    'order',
    'inventory_check',
    'collection',
    'technical_support',
  ];
  const validStock = ['full', 'partial', 'out_of_stock'];

  const clientType = validClientTypes.includes(body.clientType)
    ? body.clientType
    : 'vet_pharmacy';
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

  const orderValueSyp = Math.min(
    1000000000,
    Math.max(0, Math.round(Number(body.orderValueSyp) || 0))
  );
  const hasGps = Boolean(body.hasGps);
  const gpsLat = hasGps ? Math.max(-90, Math.min(90, Number(body.gpsLat) || 0)) : 0;
  const gpsLng = hasGps ? Math.max(-180, Math.min(180, Number(body.gpsLng) || 0)) : 0;
  const gpsAccuracy = hasGps ? Math.max(0, Math.min(100000, Number(body.gpsAccuracy) || 0)) : 0;
  const visitedAtIso =
    typeof body.visitedAtIso === 'string' && body.visitedAtIso.length >= 10
      ? body.visitedAtIso.slice(0, 40)
      : new Date().toISOString();

  // Always enforce rep_id and route strictly to the rep's assigned supervisor from DB
  const assignedSupervisorId = me.role === 'rep' ? me.supervisor_id : me.id;
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT id, rep_id FROM visit_reports WHERE id = ?')
    .get(clientReportId) as { id: string; rep_id: string } | undefined;

  if (existing && existing.rep_id !== me.id) {
    res.status(403).json({ error: 'لا تملك صلاحية تعديل هذا التقرير.' });
    return;
  }

  if (!existing) {
    db.prepare(
      `INSERT INTO visit_reports (
        id, rep_id, rep_name, supervisor_id, governorate, area, client_name, client_type,
        client_phone, visit_purpose, products_json, stock_availability, order_value_syp, notes,
        has_gps, gps_lat, gps_lng, gps_accuracy, photo_count, visited_at_iso,
        review_status, supervisor_notes, reviewed_by, reviewed_at_iso, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', '', ?, ?)`
    ).run(
      clientReportId,
      me.id,
      me.full_name,
      assignedSupervisorId,
      governorate,
      typeof body.area === 'string' ? body.area.trim().slice(0, 100) : '',
      clientName,
      clientType,
      typeof body.clientPhone === 'string' ? body.clientPhone.trim().slice(0, 30) : '',
      visitPurpose,
      JSON.stringify(products),
      stockAvailability,
      orderValueSyp,
      typeof body.notes === 'string' ? body.notes.trim().slice(0, 1500) : '',
      hasGps ? 1 : 0,
      gpsLat,
      gpsLng,
      gpsAccuracy,
      validPhotos.length,
      visitedAtIso,
      now,
      now
    );

    if (assignedSupervisorId && assignedSupervisorId !== me.id) {
      addNotification(
        assignedSupervisorId,
        'تقرير زيارة ميدانية جديد',
        `أرسل المندوب ${me.full_name} تقرير زيارة: ${clientName} (${governorate}).`,
        'new_report'
      );
    }
  }

  for (const photo of validPhotos) {
    const existsPhoto = db
      .prepare('SELECT id FROM visit_photos WHERE id = ?')
      .get(photo.id);
    if (!existsPhoto) {
      db.prepare(
        'INSERT INTO visit_photos (id, report_id, rep_id, data_url, caption, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(photo.id, clientReportId, me.id, photo.dataUrl, photo.caption, now);
    }
  }

  res.status(201).json({ ok: true, id: clientReportId });
});

app.get('/api/reports/:id/photos', requireAuth, requireActive, (req: AuthedRequest, res) => {
  const me = req.authUser!;
  const reportId = String(req.params.id || '').trim();
  const report = db
    .prepare('SELECT id, rep_id, supervisor_id FROM visit_reports WHERE id = ?')
    .get(reportId) as { id: string; rep_id: string; supervisor_id: string | null } | undefined;

  if (!report) {
    res.status(404).json({ error: 'التقرير غير موجود.' });
    return;
  }

  const allowed =
    me.role === 'admin' ||
    report.rep_id === me.id ||
    (me.role === 'supervisor' && report.supervisor_id === me.id);

  if (!allowed) {
    res.status(403).json({ error: 'غير مصرح بمشاهدة صور هذا التقرير.' });
    return;
  }

  const photos = db
    .prepare('SELECT id, data_url AS dataUrl, caption FROM visit_photos WHERE report_id = ?')
    .all(reportId);
  res.json({ photos });
});

app.patch('/api/reports/:id/review', requireAuth, requireActive, (req: AuthedRequest, res) => {
  const me = req.authUser!;
  const reportId = String(req.params.id || '').trim();
  const report = db
    .prepare('SELECT id, rep_id, supervisor_id, client_name FROM visit_reports WHERE id = ?')
    .get(reportId) as
    | { id: string; rep_id: string; supervisor_id: string | null; client_name: string }
    | undefined;

  if (!report) {
    res.status(404).json({ error: 'التقرير غير موجود.' });
    return;
  }

  const allowed =
    me.role === 'admin' || (me.role === 'supervisor' && report.supervisor_id === me.id);
  if (!allowed) {
    res.status(403).json({ error: 'يمكن للمشرف المسؤول أو مدير النظام فقط مراجعة هذا التقرير.' });
    return;
  }

  const reviewStatus = ['pending', 'approved', 'follow_up'].includes(req.body?.reviewStatus)
    ? req.body.reviewStatus
    : 'pending';
  const supervisorNotes =
    typeof req.body?.supervisorNotes === 'string'
      ? req.body.supervisorNotes.trim().slice(0, 1000)
      : '';
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE visit_reports
     SET review_status = ?, supervisor_notes = ?, reviewed_by = ?, reviewed_at_iso = ?, updated_at = ?
     WHERE id = ?`
  ).run(reviewStatus, supervisorNotes, me.full_name, now, now, reportId);

  const statusAr =
    reviewStatus === 'approved'
      ? 'تم اعتماد التقرير'
      : reviewStatus === 'follow_up'
      ? 'تم تحديد التقرير للمتابعة'
      : 'تم إرجاع التقرير لقيد المراجعة';
  addNotification(
    report.rep_id,
    `${statusAr}: ${report.client_name}`,
    supervisorNotes ? `ملاحظة ${me.full_name}: ${supervisorNotes}` : `تمت مراجعة التقرير بواسطة ${me.full_name}.`,
    'report_reviewed'
  );

  res.json({ ok: true });
});

app.delete('/api/reports/:id', requireAuth, requireActive, (req: AuthedRequest, res) => {
  const me = req.authUser!;
  const reportId = String(req.params.id || '').trim();
  const report = db
    .prepare('SELECT id, rep_id, supervisor_id, review_status FROM visit_reports WHERE id = ?')
    .get(reportId) as
    | { id: string; rep_id: string; supervisor_id: string | null; review_status: string }
    | undefined;

  if (!report) {
    res.status(404).json({ error: 'التقرير غير موجود.' });
    return;
  }

  const allowed =
    me.role === 'admin' ||
    (me.role === 'supervisor' && report.supervisor_id === me.id) ||
    (report.rep_id === me.id && report.review_status === 'pending');

  if (!allowed) {
    res.status(403).json({ error: 'لا تملك صلاحية حذف هذا التقرير.' });
    return;
  }

  db.prepare('DELETE FROM visit_photos WHERE report_id = ?').run(reportId);
  db.prepare('DELETE FROM visit_reports WHERE id = ?').run(reportId);
  res.json({ ok: true });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'نقطة الاتصال المطلوبة غير موجودة.' });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  console.error('Server request error:', req.method, req.originalUrl, err);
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

async function startServer() {
  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
        allowedHosts: true,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Akbaytara server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
