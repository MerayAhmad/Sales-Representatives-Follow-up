export type UserRole = 'admin' | 'supervisor' | 'rep';

export type AccountStatus = 'pending' | 'active' | 'rejected' | 'suspended';

export type ClientType =
  | 'vet_pharmacy'
  | 'poultry_farm'
  | 'livestock_farm'
  | 'vet_clinic'
  | 'distributor';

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
  unreadNotifications: number;
  reportCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  title: string;
  body: string;
  type: string;
  is_read: number;
  created_at: string;
}

export interface VisitPhotoDraft {
  id: string;
  dataUrl: string;
  caption: string;
  sizeKb: number;
}

export interface VisitReport {
  id: string;
  clientReportId: string;
  repId: string;
  repName: string;
  supervisorId?: string | null;
  supervisorName?: string;
  governorate: string;
  area: string;
  clientName: string;
  clientType: ClientType;
  clientPhone: string;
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
  repId: string;
  repName: string;
  governorate: string;
  area: string;
  clientName: string;
  clientType: ClientType;
  clientPhone: string;
  visitPurpose: VisitPurpose;
  products: string[];
  stockAvailability: StockAvailability;
  orderValueSyp: number;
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

export const CLIENT_TYPE_LABELS: Record<ClientType, string> = {
  vet_pharmacy: 'صيدلية بيطرية',
  poultry_farm: 'مزرعة دواجن',
  livestock_farm: 'مزرعة أبقار وأغنام',
  vet_clinic: 'عيادة طبيب بيطري',
  distributor: 'موزع / مستودع فرعي',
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
  rep: 'مندوب ميداني',
};

export const STATUS_LABELS: Record<AccountStatus, string> = {
  pending: 'بانتظار الموافقة',
  active: 'مفعّل',
  rejected: 'مرفوض',
  suspended: 'موقوف',
};

export const VET_PRODUCT_OPTIONS: string[] = [
  'مضادات حيوية واسعة الطيف (إنروفلوكساسين / دوكسي)',
  'مضادات الكوكسيديا للدواجن',
  'فيتامينات وأملاح معدنية (AD3E + سيلينيوم)',
  'مضادات طفيليات داخلية وخارجية (إيفرمكتين)',
  'مطهرات ومعقمات حظائر ومزارع',
  'لقاحات دواجن ومجترّات',
  'مقويات كبد ومنشطات نمو',
  'علاجات التهاب الضرع للأبقار',
];
