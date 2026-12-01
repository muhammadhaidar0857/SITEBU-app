import { HarvestProgram } from '../types/harvest';

const DB_NAME = 'sitebu-sw-db';
const DB_VERSION = 1;
const STORE_STATE = 'state';
const STORE_NOTIFIED = 'notified';

export type NotificationPermState = NotificationPermission | 'unsupported';

interface SwSyncProgramPayload {
  id: string;
  nomorPetak: string;
  kodeAncakan: string;
  namaRombongan: string;
  vendor?: string;
  tanggalMulai: string;
  status: string;
}

export function isNotificationSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator
  );
}

export function getNotificationPermission(): NotificationPermState {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

function openSwDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_NOTIFIED)) {
        db.createObjectStore(STORE_NOTIFIED, { keyPath: 'nomorPetak' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveProgramsToSwDb(programs: SwSyncProgramPayload[]): Promise<void> {
  try {
    const db = await openSwDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, 'readwrite');
      const store = tx.objectStore(STORE_STATE);
      const req = store.put({
        key: 'active_programs',
        programs,
        updatedAt: Date.now(),
      });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Abaikan jika penyimpanan IndexedDB dibatasi browser
  }
}

export async function registerPeriodicOverdueCheck(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const regWithSync = registration as ServiceWorkerRegistration & {
      periodicSync?: {
        register: (tag: string, options?: { minInterval: number }) => Promise<void>;
      };
      sync?: {
        register: (tag: string) => Promise<void>;
      };
    };

    if (regWithSync.periodicSync && 'permissions' in navigator) {
      try {
        const status = await navigator.permissions.query({
          name: 'periodic-background-sync' as PermissionName,
        });
        if (status.state === 'granted') {
          await regWithSync.periodicSync.register('sitebu-check-36h', {
            minInterval: 15 * 60 * 1000,
          });
        }
      } catch {
        // Periodic Background Sync opsional, fallback ke trigger & sync lainnya
      }
    }

    if (regWithSync.sync) {
      try {
        await regWithSync.sync.register('sitebu-check-36h');
      } catch {
        // Abaikan jika browser membatasi Background Sync
      }
    }
  } catch {
    // Abaikan jika SW belum siap
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermState> {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      await registerPeriodicOverdueCheck();
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function syncProgramsAndCheckOverdue36h(
  programs: HarvestProgram[],
  forceCheck = false
): Promise<void> {
  const payload: SwSyncProgramPayload[] = programs.map((p) => ({
    id: p.id,
    nomorPetak: p.nomorPetak,
    kodeAncakan: p.kodeAncakan,
    namaRombongan: p.namaRombongan,
    vendor: p.vendor,
    tanggalMulai: p.tanggalMulai,
    status: p.status,
  }));

  await saveProgramsToSwDb(payload);

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const targetWorker = navigator.serviceWorker.controller || registration.active;
    if (targetWorker) {
      targetWorker.postMessage({
        type: 'SYNC_ACTIVE_PROGRAMS',
        programs: payload,
        forceCheck,
      });
    }
    if (getNotificationPermission() === 'granted') {
      await registerPeriodicOverdueCheck();
    }
  } catch {
    // Abaikan jika SW belum aktif
  }
}

export async function triggerOverdue36hCheck(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (getNotificationPermission() !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const targetWorker = navigator.serviceWorker.controller || registration.active;
    if (targetWorker) {
      targetWorker.postMessage({
        type: 'CHECK_OVERDUE_36H',
        forceCheck: false,
      });
    }
  } catch {
    // Abaikan
  }
}

export function subscribeSwOpenPetak(
  onOpenPetak: (nomorPetak: string) => void
): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  const handler = (event: MessageEvent) => {
    const data = event.data;
    if (data && typeof data === 'object' && data.type === 'OPEN_PETAK' && data.nomorPetak) {
      onOpenPetak(String(data.nomorPetak).trim().toUpperCase());
    }
  };

  navigator.serviceWorker.addEventListener('message', handler);
  return () => {
    navigator.serviceWorker.removeEventListener('message', handler);
  };
}

export function consumeInitialPetakFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const petakParam = url.searchParams.get('petak');
    if (!petakParam) return null;
    const normalized = petakParam.trim().toUpperCase();
    url.searchParams.delete('petak');
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', cleanUrl || '/');
    return normalized || null;
  } catch {
    return null;
  }
}
