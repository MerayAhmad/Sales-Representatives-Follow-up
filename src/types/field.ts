export type UserRole = 'admin' | 'supervisor' | 'accountant' | 'rep';

export type AccountStatus = 'pending' | 'active' | 'rejected' | 'suspended';

export type ActiveClientType = 'doctor' | 'breeder' | 'pharmacy' | 'other';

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

export type ActiveMovementTxType = 'cash_sale' | 'credit_sale' | 'cash_receipt';

export type ServiceCategoryType = 'transfer' | 'conversion' | 'maintenance' | 'other';

export type JourneyEventType =
  | 'idle_stop'
  | 'active_movement'
  | 'marketing_task'
  | 'service'
  | 'personal_movement';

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
  accountCode: string;
  repId: string;
  repName: string;
  supervisorId?: string | null;
  supervisorName?: string;
  accountantId?: string | null;
  accountantName?: string;
  clientName: string;
  clientType: ClientType;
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

export interface VideoDraft {
  id: string;
  dataUrl: string;
  mimeType: string;
  durationSec: number;
  sizeKb: number;
}

export interface JourneyGpsPoint {
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  timestampIso: string;
}

export interface JourneyMediaRef {
  mediaId: string;
  kind: 'voice' | 'photo' | 'video';
  mimeType: string;
  durationSec: number;
  caption: string;
  sizeKb: number;
}

export interface ActiveMovementTransaction {
  type: ActiveMovementTxType;
  amount: number;
  currency: InvoiceCurrency;
}

export interface LocalJourneyEvent {
  id: string;
  type: JourneyEventType;
  timestampIso: string;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  voiceNote: VoiceNoteDraft | null;
  photos: VisitPhotoDraft[];
  video: VideoDraft | null;
  notes?: string;
  // active_movement specific fields
  clientId?: string;
  clientAccountCode?: string;
  clientName?: string;
  clientType?: ClientType;
  clientTypeCustom?: string;
  clientPhone?: string;
  governorate?: string;
  area?: string;
  transactions?: ActiveMovementTransaction[];
  // service specific fields
  serviceType?: ServiceCategoryType;
  serviceTypeCustom?: string;
}

export interface LocalOutboxJourney {
  id: string;
  tripCode: string;
  repId: string;
  repName: string;
  governorate: string;
  phase: 'awaiting_start_voice' | 'in_progress' | 'awaiting_end_voice' | 'ready_to_sync';
  startPoint: JourneyGpsPoint;
  startVoiceNote: VoiceNoteDraft | null;
  events: LocalJourneyEvent[];
  endPoint: JourneyGpsPoint | null;
  endVoiceNote: VoiceNoteDraft | null;
  syncState: OutboxSyncState;
  lastError?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface JourneyEventSummary {
  id: string;
  type: JourneyEventType;
  timestampIso: string;
  hasGps: boolean;
  gpsLat: number;
  gpsLng: number;
  gpsAccuracy: number;
  notes?: string;
  clientId?: string;
  clientAccountCode?: string;
  clientName?: string;
  clientType?: ClientType;
  clientTypeCustom?: string;
  clientPhone?: string;
  governorate?: string;
  area?: string;
  transactions?: ActiveMovementTransaction[];
  serviceType?: ServiceCategoryType;
  serviceTypeCustom?: string;
  voiceMedia: JourneyMediaRef | null;
  photoMedia: JourneyMediaRef[];
  videoMedia: JourneyMediaRef | null;
}

export type JourneyEditApprovalStatus = 'none' | 'requested' | 'approved' | 'rejected';

export interface JourneyReport {
  id: string;
  tripCode: string;
  repId: string;
  repName: string;
  supervisorId: string | null;
  supervisorName: string;
  accountantId: string | null;
  accountantName: string;
  governorate: string;
  startedAtIso: string;
  endedAtIso: string;
  startPoint: JourneyGpsPoint;
  startVoiceMedia: JourneyMediaRef | null;
  endPoint: JourneyGpsPoint | null;
  endVoiceMedia: JourneyMediaRef | null;
  events: JourneyEventSummary[];
  eventCount: number;
  audioCount: number;
  photoCount: number;
  videoCount: number;
  gpsCount: number;
  reviewStatus: ReviewStatus;
  supervisorNotes: string;
  reviewedBy: string;
  reviewedAtIso: string;
  editApprovalStatus?: JourneyEditApprovalStatus;
  editRequestNote?: string;
  editRequestedAtIso?: string;
  editApprovedBy?: string;
  editApprovedAtIso?: string;
  editApprovalNote?: string;
  isLegacyReport?: boolean;
  createdAt: string;
  updatedAt: string;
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
  { value: 'other', label: 'أخرى' },
];

export const CLIENT_TYPE_LABELS: Record<ClientType, string> = {
  doctor: 'طبيب',
  breeder: 'مربي',
  pharmacy: 'صيدلية',
  other: 'أخرى',
  vet_pharmacy: 'صيدلية',
  vet_clinic: 'طبيب',
  poultry_farm: 'مربي (دواجن)',
  livestock_farm: 'مربي (مواشي)',
  distributor: 'موزع / مستودع',
};

export function formatClientTypeLabel(type: ClientType, custom?: string): string {
  if (type === 'other' && custom && custom.trim()) {
    return custom.trim();
  }
  return CLIENT_TYPE_LABELS[type] || String(type);
}

export const ACTIVE_MOVEMENT_TX_OPTIONS: { value: ActiveMovementTxType; label: string; amountLabel: string }[] = [
  { value: 'cash_sale', label: 'بيع نقدي', amountLabel: 'قيمة الفاتورة' },
  { value: 'credit_sale', label: 'بيع دين', amountLabel: 'قيمة الفاتورة' },
  { value: 'cash_receipt', label: 'قبض نقدي', amountLabel: 'قيمة القبض' },
];

export const ACTIVE_MOVEMENT_TX_LABELS: Record<ActiveMovementTxType, string> = {
  cash_sale: 'بيع نقدي',
  credit_sale: 'بيع دين',
  cash_receipt: 'قبض نقدي',
};

export const SERVICE_CATEGORY_OPTIONS: { value: ServiceCategoryType; label: string }[] = [
  { value: 'transfer', label: 'مناقلة' },
  { value: 'conversion', label: 'تحويل' },
  { value: 'maintenance', label: 'صيانة' },
  { value: 'other', label: 'أخرى' },
];

export const SERVICE_CATEGORY_LABELS: Record<ServiceCategoryType, string> = {
  transfer: 'مناقلة',
  conversion: 'تحويل',
  maintenance: 'صيانة',
  other: 'أخرى',
};

export const JOURNEY_EVENT_LABELS: Record<JourneyEventType, string> = {
  idle_stop: 'توقف بدون حركة فعالة',
  active_movement: 'حركة فعالة',
  marketing_task: 'مهمة تسويقية',
  service: 'خدمة',
  personal_movement: 'حركة خاصة (شخصية)',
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
