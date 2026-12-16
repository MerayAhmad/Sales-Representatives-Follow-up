import type {
  ClientRecord,
  JourneyReport,
  LocalOutboxClient,
  LocalOutboxJourney,
  LocalOutboxReport,
  UserProfile,
  VisitPhotoDraft,
  VisitReport,
} from '../types/field';

const DB_NAME = 'akbaytara_offline_v1';
const DB_VERSION = 3;
const STORE_OUTBOX = 'outbox';
const STORE_SESSION = 'session_cache';
const STORE_REPORTS = 'reports_cache';
const STORE_CLIENTS_OUTBOX = 'clients_outbox';
const STORE_CLIENTS_CACHE = 'clients_cache';
const STORE_JOURNEYS_OUTBOX = 'journeys_outbox';
const STORE_JOURNEYS_CACHE = 'journeys_cache';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        db.createObjectStore(STORE_OUTBOX, { keyPath: 'clientReportId' });
      }
      if (!db.objectStoreNames.contains(STORE_SESSION)) {
        db.createObjectStore(STORE_SESSION, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_REPORTS)) {
        db.createObjectStore(STORE_REPORTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CLIENTS_OUTBOX)) {
        db.createObjectStore(STORE_CLIENTS_OUTBOX, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CLIENTS_CACHE)) {
        db.createObjectStore(STORE_CLIENTS_CACHE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_JOURNEYS_OUTBOX)) {
        db.createObjectStore(STORE_JOURNEYS_OUTBOX, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_JOURNEYS_CACHE)) {
        db.createObjectStore(STORE_JOURNEYS_CACHE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOutboxReport(report: LocalOutboxReport): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).put(report);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOutboxReports(repId?: string): Promise<LocalOutboxReport[]> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readonly');
    const req = tx.objectStore(STORE_OUTBOX).getAll();
    req.onsuccess = () => {
      const items = (req.result as LocalOutboxReport[]) || [];
      const filtered = repId ? items.filter((item) => item.repId === repId) : items;
      filtered.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
      resolve(filtered);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteOutboxReport(clientReportId: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).delete(clientReportId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveOutboxClient(client: LocalOutboxClient): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIENTS_OUTBOX, 'readwrite');
    tx.objectStore(STORE_CLIENTS_OUTBOX).put(client);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOutboxClients(repId?: string): Promise<LocalOutboxClient[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_CLIENTS_OUTBOX, 'readonly');
      const req = tx.objectStore(STORE_CLIENTS_OUTBOX).getAll();
      req.onsuccess = () => {
        const items = (req.result as LocalOutboxClient[]) || [];
        const filtered = repId ? items.filter((c) => c.repId === repId) : items;
        filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(filtered);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function deleteOutboxClient(clientId: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIENTS_OUTBOX, 'readwrite');
    tx.objectStore(STORE_CLIENTS_OUTBOX).delete(clientId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cacheSyncedClients(clients: ClientRecord[]): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_CLIENTS_CACHE, 'readwrite');
      const store = tx.objectStore(STORE_CLIENTS_CACHE);
      store.clear();
      for (const c of clients) {
        store.put(c);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal cache error
  }
}

export async function updateCachedClient(client: ClientRecord): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_CLIENTS_CACHE, 'readwrite');
      tx.objectStore(STORE_CLIENTS_CACHE).put(client);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal cache error
  }
}

export async function deleteCachedClient(clientId: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_CLIENTS_CACHE, 'readwrite');
      tx.objectStore(STORE_CLIENTS_CACHE).delete(clientId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal cache error
  }
}

export async function getCachedSyncedClients(repId?: string): Promise<ClientRecord[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_CLIENTS_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CLIENTS_CACHE).getAll();
      req.onsuccess = () => {
        const items = (req.result as ClientRecord[]) || [];
        const filtered = repId ? items.filter((c) => c.repId === repId) : items;
        filtered.sort((a, b) => a.clientName.localeCompare(b.clientName, 'ar'));
        resolve(filtered);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function getCombinedRepClients(
  repId: string
): Promise<(ClientRecord & { isPendingSync?: boolean })[]> {
  const [synced, pending] = await Promise.all([
    getCachedSyncedClients(repId),
    getOutboxClients(repId),
  ]);
  const map = new Map<string, ClientRecord & { isPendingSync?: boolean }>();
  for (const c of synced) {
    map.set(c.id, { ...c, isPendingSync: false });
  }
  for (const c of pending) {
    map.set(c.id, { ...c, isPendingSync: true });
  }
  return Array.from(map.values()).sort((a, b) =>
    a.clientName.localeCompare(b.clientName, 'ar')
  );
}

export async function cacheUserProfile(profile: UserProfile): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_SESSION, 'readwrite');
      tx.objectStore(STORE_SESSION).put({ key: 'active_profile', profile });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal if browser blocks IndexedDB in restricted contexts
  }
}

export async function getCachedUserProfile(): Promise<UserProfile | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_SESSION, 'readonly');
      const req = tx.objectStore(STORE_SESSION).get('active_profile');
      req.onsuccess = () => resolve((req.result?.profile as UserProfile) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearCachedUserProfile(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_SESSION, 'readwrite');
      tx.objectStore(STORE_SESSION).delete('active_profile');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function cacheSyncedReports(reports: VisitReport[]): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_REPORTS, 'readwrite');
    const store = tx.objectStore(STORE_REPORTS);
    store.clear();
    for (const r of reports) {
      store.put(r);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCachedSyncedReports(repId?: string): Promise<VisitReport[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_REPORTS, 'readonly');
      const req = tx.objectStore(STORE_REPORTS).getAll();
      req.onsuccess = () => {
        const items = (req.result as VisitReport[]) || [];
        const filtered = repId ? items.filter((r) => r.repId === repId) : items;
        filtered.sort((a, b) => b.visitedAtIso.localeCompare(a.visitedAtIso));
        resolve(filtered);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export function generateClientReportId(uid: string): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'rep';
  const rand = Math.random().toString(36).slice(2, 8);
  return `vr_${safeUid}_${Date.now()}_${rand}`;
}

export function generateClientRecordId(uid: string): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'rep';
  const rand = Math.random().toString(36).slice(2, 8);
  return `cli_${safeUid}_${Date.now()}_${rand}`;
}

export function generateJourneyId(uid: string): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'rep';
  const rand = Math.random().toString(36).slice(2, 8);
  return `jr_${safeUid}_${Date.now()}_${rand}`;
}

export function generateJourneyEventId(): string {
  return `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function generateMediaId(prefix = 'med'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function saveOutboxJourney(journey: LocalOutboxJourney): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_JOURNEYS_OUTBOX, 'readwrite');
    tx.objectStore(STORE_JOURNEYS_OUTBOX).put(journey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOutboxJourneys(repId?: string): Promise<LocalOutboxJourney[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_JOURNEYS_OUTBOX, 'readonly');
      const req = tx.objectStore(STORE_JOURNEYS_OUTBOX).getAll();
      req.onsuccess = () => {
        const items = (req.result as LocalOutboxJourney[]) || [];
        const filtered = repId ? items.filter((j) => j.repId === repId) : items;
        filtered.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
        resolve(filtered);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function deleteOutboxJourney(journeyId: string): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_JOURNEYS_OUTBOX, 'readwrite');
    tx.objectStore(STORE_JOURNEYS_OUTBOX).delete(journeyId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cacheSyncedJourneys(journeys: JourneyReport[]): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_JOURNEYS_CACHE, 'readwrite');
      const store = tx.objectStore(STORE_JOURNEYS_CACHE);
      store.clear();
      for (const j of journeys) {
        store.put(j);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal cache error
  }
}

export async function getCachedSyncedJourneys(repId?: string): Promise<JourneyReport[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_JOURNEYS_CACHE, 'readonly');
      const req = tx.objectStore(STORE_JOURNEYS_CACHE).getAll();
      req.onsuccess = () => {
        const items = (req.result as JourneyReport[]) || [];
        const filtered = repId ? items.filter((j) => j.repId === repId) : items;
        filtered.sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
        resolve(filtered);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function compressImageToDataUrl(file: File, caption = ''): Promise<VisitPhotoDraft> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة'));
      img.onload = () => {
        const maxDim = 900;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذر معالجة الصورة'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.68;
        let output = canvas.toDataURL('image/jpeg', quality);
        while (output.length > 320000 && quality > 0.3) {
          quality -= 0.1;
          output = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(output);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });

  const sizeKb = Math.round((dataUrl.length * 0.75) / 1024);
  const photoId = `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id: photoId,
    dataUrl,
    caption: caption.slice(0, 200),
    sizeKb,
  };
}
