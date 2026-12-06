export type UserRole = 'admin' | 'supervisor' | 'accountant' | 'rep';

export type AccountStatus = 'pending' | 'active' | 'rejected' | 'suspended';

export type ActiveClientType = 'doctor' | 'breeder' | 'pharmacy';

export type LegacyClientType =
  | 'vet_pharmacy'
  | 'poultry_farm'
  | 'livestock_farm'
  | 'vet_clinic'
  | 'distributor';

export type ClientType = ActiveClientType | LegacyClientType;

export type ReportCategory = 'visit' | 'personal_stop';

export type VisitOutcomeType = 'with_financial' | 'without_financial' | '';

export type NoFinancialReason =
  | 'client_present_no_financial'
  | 'client_absent'
  | 'shop_closed';

export type FinancialTransactionType =
  | 'cash_invoice'
  | 'credit_invoice'
  | 'account_invoice';

export type InvoiceCurrency = 'SYP' | 'USD';

export type VoiceNoteCategory = 'technical' | 'financial' | 'both';

export type VisitPurpose =
  | 'promotion'
  | 'order'
  | 'inventory_check'
  | 'collection'
  | 'technical_support';

export type StockAvailability = 'full' | 'partial' | 'out_of_stock';

export type ReviewStatus = 'pending' | 'approved' | 'follow_up';

export type OutboxSyncState = 'draft' | 'pending_sync' | 'syncing' | 'sync_error';

export interface UserProfile {
  id: string;
  uid: string;
  username: string;
  fullName: string;
  phone: string;
  email: string;
  governorate: string;
  territory: string;
  role: UserRole;
  status: AccountStatus;
  isActive: boolean;
  supervisorId: string | null;
  supervisorName: string;
  accountantId: string | null;
  accountantName: string;
  unreadNotifications: number;
  reportCount?: number;
  clientCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  title: string;
  body: string;
  type: string;
  report_id?: string;
  is_read: number;
  created_at: string;
}

export interface ClientRecord {
  id: string;
  repId: string;
  repName: string;
  supervisorId?: string | null;
  supervisorName?: string;
  accountantId?: string | null;
  accountantName?: string;
  clientName: string;
  clientType: ClientType;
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

export interface LocalOutboxClient extends ClientRecord {
  syncState: 'pending_sync' | 'syncing' | 'sync_error';
  lastError?: string;
}

export interface VisitPhotoDraft {
  id: string;
  dataUrl: string;
  caption: string;
  sizeKb: number;
}

export interface VoiceNoteDraft {
  dataUrl: string;
  mimeType: string;
  durationSec: number;
  category: VoiceNoteCategory;
  sizeKb: number;
}

export interface VisitReport {
  id: string;
  clientReportId: string;
  clientId?: string;
  repId: string;
  repName: string;
  supervisorId?: string | null;
  supervisorName?: string;
  accountantId?: string | null;
  accountantName?: string;
  reportCategory: ReportCategory;
  visitOutcomeType: VisitOutcomeType;
  noFinancialReasons: NoFinancialReason[];
  governorate: string;
  area: string;
  clientName: string;
  clientType: ClientType;
  clientPhone: string;
  financialTypes: FinancialTransactionType[];
  invoiceAmount: number;
  invoiceCurrency: InvoiceCurrency;
  hasVoiceNote: boolean;
  voiceNoteDurationSec: number;
  voiceNoteCategory: VoiceNoteCategory | '';
  visitPurpose: VisitPurpose;
  products: string[];
  stockAvailability: StockAvailability;
  orderValueSyp: number;
  notes: string;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  photoCount: number;
  visitedAtIso: string;
  reviewStatus: ReviewStatus;
  supervisorNotes: string;
  reviewedBy: string;
  reviewedAtIso: string;
}

export interface LocalOutboxReport {
  clientReportId: string;
  clientId?: string;
  saveAsNewClient?: boolean;
  reportCategory: ReportCategory;
  visitOutcomeType: VisitOutcomeType;
  noFinancialReasons: NoFinancialReason[];
  repId: string;
  repName: string;
  governorate: string;
  area: string;
  clientName: string;
  clientType: ClientType;
  clientPhone: string;
  financialTypes: FinancialTransactionType[];
  invoiceAmount: number;
  invoiceCurrency: InvoiceCurrency;
  voiceNote: VoiceNoteDraft | null;
  notes: string;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  photos: VisitPhotoDraft[];
  visitedAtIso: string;
  syncState: OutboxSyncState;
  lastError?: string;
  updatedAtIso: string;
}

export const SYRIAN_GOVERNORATES: string[] = [
  'دمشق',
  'ريف دمشق',
  'حلب',
  'حمص',
  'حماة',
  'اللاذقية',
  'طرطوس',
  'إدلب',
  'درعا',
  'السويداء',
  'دير الزور',
  'الحسكة',
  'الرقة',
  'القنيطرة',
];

export const ACTIVE_CLIENT_TYPE_OPTIONS: { value: ActiveClientType; label: string }[] = [
  { value: 'doctor', label: 'طبيب' },
  { value: 'breeder', label: 'مربي' },
  { value: 'pharmacy', label: 'صيدلية' },
];

export const CLIENT_TYPE_LABELS: Record<ClientType, string> = {
  doctor: 'طبيب',
  breeder: 'مربي',
  pharmacy: 'صيدلية',
  vet_pharmacy: 'صيدلية',
  vet_clinic: 'طبيب',
  poultry_farm: 'مربي (دواجن)',
  livestock_farm: 'مربي (مواشي)',
  distributor: 'موزع / مستودع',
};

export const VISIT_OUTCOME_LABELS: Record<Exclude<VisitOutcomeType, ''>, string> = {
  with_financial: 'زيارة مع حركة مالية',
  without_financial: 'زيارة بدون حركة مالية',
};

export const NO_FINANCIAL_REASON_OPTIONS: { value: NoFinancialReason; label: string }[] = [
  { value: 'client_present_no_financial', label: 'العميل موجود بدون حركة مالية' },
  { value: 'client_absent', label: 'العميل غير موجود' },
  { value: 'shop_closed', label: 'محل العميل مغلق' },
];

export const NO_FINANCIAL_REASON_LABELS: Record<NoFinancialReason, string> = {
  client_present_no_financial: 'العميل موجود بدون حركة مالية',
  client_absent: 'العميل غير موجود',
  shop_closed: 'محل العميل مغلق',
};

export const FINANCIAL_TYPE_OPTIONS: { value: FinancialTransactionType; label: string }[] = [
  { value: 'cash_invoice', label: 'فاتورة نقدي' },
  { value: 'credit_invoice', label: 'فاتورة دين' },
  { value: 'account_invoice', label: 'فاتورة من حساب' },
];

export const FINANCIAL_TYPE_LABELS: Record<FinancialTransactionType, string> = {
  cash_invoice: 'فاتورة نقدي',
  credit_invoice: 'فاتورة دين',
  account_invoice: 'فاتورة من حساب',
};

export const CURRENCY_LABELS: Record<InvoiceCurrency, string> = {
  SYP: 'ليرة سورية',
  USD: 'دولار أمريكي',
};

export const CURRENCY_SHORT_LABELS: Record<InvoiceCurrency, string> = {
  SYP: 'ل.س',
  USD: 'دولار ($)',
};

export const VOICE_CATEGORY_LABELS: Record<VoiceNoteCategory, string> = {
  technical: 'ملاحظة فنية',
  financial: 'ملاحظة مالية',
  both: 'ملاحظة فنية ومالية',
};

export const VISIT_PURPOSE_LABELS: Record<VisitPurpose, string> = {
  promotion: 'تعريف بأصناف جديدة',
  order: 'استلام طلبية مبيعات',
  inventory_check: 'جرد ومتابعة مخزون',
  collection: 'تحصيل ذمم مالية',
  technical_support: 'متابعة حالة مرضية / دعم فني',
};

export const STOCK_AVAILABILITY_LABELS: Record<StockAvailability, string> = {
  full: 'متوفر بالكامل',
  partial: 'نقص جزئي في الأصناف',
  out_of_stock: 'نفاد المخزون',
};

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: 'بانتظار المراجعة',
  approved: 'معتمد',
  follow_up: 'يحتاج متابعة',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'مدير النظام',
  supervisor: 'مشرف المندوبين',
  accountant: 'محاسب',
  rep: 'مندوب ميداني',
};

export const STATUS_LABELS: Record<AccountStatus, string> = {
  pending: 'بانتظار الموافقة',
  active: 'مفعّل',
  rejected: 'مرفوض',
  suspended: 'موقوف',
};
