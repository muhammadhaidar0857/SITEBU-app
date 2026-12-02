import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
// Konfigurasi Firebase project monitoring-tebang
const firebaseConfig = {
  apiKey: "AIzaSyDvnJ-90Xlg7aRRGbq6rRwqclj1t2HbJaM",
  authDomain: "monitoring-tebang.firebaseapp.com",
  databaseURL: "https://monitoring-tebang-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "monitoring-tebang",
  storageBucket: "monitoring-tebang.firebasestorage.app",
  messagingSenderId: "882268856318",
  appId: "1:882268856318:web:4159eb75a211f0e83a2aaf",
  measurementId: "G-NHMJ6ZEZJ2",
};

const app = initializeApp(firebaseConfig);

// Aktifkan Firestore Offline Persistence (persistentLocalCache / IndexedDB) agar aplikasi
// tetap dapat menyimpan data baru dan mengubah status selesai saat HP di kebun tanpa sinyal,
// lalu menyinkronkannya secara otomatis saat sinyal kembali.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
});

export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {
  // Tetap gunakan default persistence browser jika dibatasi oleh mode private
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export const MONITORING_TEBANG_RULES_SNIPPET = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function roleInData(d, allowed) {
      return ('role' in d && d.role in allowed) ||
        ('Role' in d && d.Role in allowed) ||
        ('ROLE' in d && d.ROLE in allowed);
    }
    function hasRoleInDoc(docId, allowed) {
      return exists(/databases/$(database)/documents/users/$(docId)) &&
        roleInData(get(/databases/$(database)/documents/users/$(docId)).data, allowed);
    }
    function hasAnyRole(allowed) {
      return request.auth != null && (
        hasRoleInDoc(request.auth.uid, allowed) || (
          request.auth.token.email != null &&
          request.auth.token.email.matches('^.+@kebun\\\\.local$') &&
          hasRoleInDoc(request.auth.token.email.split('@')[0], allowed)
        )
      );
    }
    function isAdmin() {
      return hasAnyRole(['admin', 'Admin', 'ADMIN']);
    }
    function isOwnUserDoc(userId, d) {
      return request.auth != null && (
        request.auth.uid == userId ||
        ('uid' in d && d.uid == request.auth.uid) ||
        ('email' in d && d.email == request.auth.token.email) ||
        ('Email' in d && d.Email == request.auth.token.email) ||
        ('nip' in d && request.auth.token.email == (string(d.nip) + '@kebun.local')) ||
        ('NIP' in d && request.auth.token.email == (string(d.NIP) + '@kebun.local')) ||
        (request.auth.token.email != null && request.auth.token.email == (userId + '@kebun.local'))
      );
    }
    match /users/{userId} {
      allow get: if isOwnUserDoc(userId, resource.data) || isAdmin() || hasAnyRole(['staff', 'Staff', 'STAFF']);
      allow list: if isAdmin() || hasAnyRole(['staff', 'Staff', 'STAFF']) || isOwnUserDoc(userId, resource.data);
      allow create: if request.auth != null && request.auth.uid == userId;
      allow update: if isAdmin() || (
        request.auth != null &&
        request.auth.uid == userId &&
        (!('role' in request.resource.data) || ('role' in resource.data && request.resource.data.role == resource.data.role)) &&
        (!('Role' in request.resource.data) || ('Role' in resource.data && request.resource.data.Role == resource.data.Role))
      );
    }
    match /harvest_programs/{programId} {
      allow read: if request.auth != null;
      allow create: if hasAnyRole(['pengawas', 'Pengawas', 'PENGAWAS', 'mandor', 'Mandor', 'MANDOR', 'admin', 'Admin', 'ADMIN']);
      allow update: if isAdmin() ||
        (hasAnyRole(['staff', 'Staff', 'STAFF']) && request.resource.data.status == resource.data.status && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['namaRombongan', 'vendor', 'nomorPetak', 'kodeAncakan', 'tanggalMulai', 'catatan', 'updatedAt'])) ||
        (hasAnyRole(['pengawas', 'Pengawas', 'PENGAWAS', 'mandor', 'Mandor', 'MANDOR']) && resource.data.status == 'berjalan' && request.resource.data.status == 'selesai' && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'completedByUid', 'completedByName', 'completedAt', 'updatedAt']));
      allow delete: if isAdmin();
    }
  }
}`;

