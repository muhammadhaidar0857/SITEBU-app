import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  FIELD_LIMITS,
  generateProgramId,
  getDefaultDateTimeLocal,
  HarvestProgram,
  ProgramStatus,
  sanitizeHarvestPayload,
  UserProfile,
  UserRole,
} from '../types/harvest';

const KEBUN_ID = 'kebun-utama' as const;

let lateWriteErrorListener: ((errorMessage: string) => void) | null = null;

export function setLateWriteErrorListener(
  listener: ((errorMessage: string) => void) | null
) {
  lateWriteErrorListener = listener;
}

async function raceOfflineSafeWrite(
  writePromise: Promise<void>,
  operationType: OperationType,
  path: string
): Promise<{ queuedOffline: boolean }> {
  const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const timeoutMs = isCurrentlyOffline ? 180 : 5000;

  let settled = false;
  let timedOut = false;
  const guardedPromise = writePromise.then(
    () => {
      settled = true;
    },
    (error) => {
      settled = true;
      if (!timedOut) {
        handleFirestoreError(error, operationType, path);
      } else {
        try {
          handleFirestoreError(error, operationType, path);
        } catch (structuredError) {
          const message =
            structuredError instanceof Error
              ? structuredError.message
              : String(structuredError);
          if (lateWriteErrorListener) {
            lateWriteErrorListener(message);
          }
        }
      }
    }
  );

  await Promise.race([
    guardedPromise,
    new Promise<void>((resolve) =>
      setTimeout(() => {
        timedOut = true;
        resolve();
      }, timeoutMs)
    ),
  ]);

  return { queuedOffline: !settled };
}

function normalizeRoleValue(rawRoleValue: unknown): UserRole {
  const normalized = String(rawRoleValue ?? 'staff').trim().toLowerCase();
  if (normalized === 'admin' || normalized === 'administrator') {
    return 'admin';
  }
  if (normalized === 'mandor' || normalized.includes('mandor')) {
    return 'mandor';
  }
  if (normalized === 'pengawas' || normalized === 'supervisor') {
    return 'pengawas';
  }
  return 'staff';
}

function normalizeUserProfile(
  docId: string,
  rawInput: Record<string, unknown>,
  fallbackEmail?: string | null,
  authUid?: string
): UserProfile {
  const raw = rawInput || {};
  const emailFromRaw =
    typeof raw.email === 'string' && raw.email.trim()
      ? raw.email.trim()
      : typeof raw.Email === 'string' && raw.Email.trim()
        ? raw.Email.trim()
        : fallbackEmail || '';

  const nipRaw = raw.nip ?? raw.NIP ?? raw.Nip;
  const nipFromRaw =
    nipRaw !== undefined && nipRaw !== null && String(nipRaw).trim()
      ? String(nipRaw).trim()
      : undefined;
  const nipFromEmail = emailFromRaw.toLowerCase().endsWith('@kebun.local')
    ? emailFromRaw.replace(/@kebun\.local$/i, '')
    : undefined;
  const resolvedNip = nipFromRaw || nipFromEmail;

  const rawNameCandidate =
    raw.nama ??
    raw.Nama ??
    raw.namaPekerja ??
    raw.nama_pekerja ??
    raw.NamaPekerja ??
    raw.name ??
    raw.Name ??
    raw.fullName ??
    raw.full_name ??
    raw.displayName ??
    raw.display_name;

  const resolvedName = (
    (typeof rawNameCandidate === 'string' && rawNameCandidate.trim()
      ? rawNameCandidate
      : undefined) ||
    (resolvedNip ? `Pekerja ${resolvedNip}` : undefined) ||
    (emailFromRaw ? emailFromRaw.split('@')[0] : undefined) ||
    'Pekerja Kebun'
  )
    .toString()
    .trim()
    .slice(0, FIELD_LIMITS.displayNameMax);

  const rawRoleCandidate =
    raw.role ?? raw.Role ?? raw.peran ?? raw.Peran ?? raw.jabatan ?? raw.Jabatan;
  const resolvedRole = normalizeRoleValue(rawRoleCandidate);

  const uidFromRaw = typeof raw.uid === 'string' && raw.uid.trim() ? raw.uid.trim() : undefined;

  return {
    ...(raw as Partial<UserProfile>),
    uid: authUid || uidFromRaw || docId,
    docId,
    nama: resolvedName,
    displayName: resolvedName,
    nip: resolvedNip,
    email: emailFromRaw,
    role: resolvedRole,
  };
}

async function findExistingUserDoc(
  user: User,
  nipFromEmail?: string
): Promise<{ docId: string; data: Record<string, unknown> } | null> {
  // 1. Cek langsung berdasarkan Document ID == UID Firebase Auth
  try {
    const byUidSnap = await getDoc(doc(db, 'users', user.uid));
    if (byUidSnap.exists()) {
      return { docId: byUidSnap.id, data: byUidSnap.data() as Record<string, unknown> };
    }
  } catch {
    // Lanjut ke metode pencarian berikutnya jika ditolak aturan
  }

  // 2. Cek berdasarkan Document ID == NIP (misal saat dibuat manual di Start collection pakai ID NIP)
  if (nipFromEmail) {
    try {
      const byNipIdSnap = await getDoc(doc(db, 'users', nipFromEmail));
      if (byNipIdSnap.exists()) {
        return { docId: byNipIdSnap.id, data: byNipIdSnap.data() as Record<string, unknown> };
      }
    } catch {
      // Abaikan jika tidak ditemukan / dibatasi rules
    }
  }

  // 3. Cek berdasarkan query field (uid, email, nip string/number) untuk dokumen Auto-ID dari Start collection
  const candidateQueries = [
    query(collection(db, 'users'), where('uid', '==', user.uid), limit(1)),
  ];
  if (user.email) {
    candidateQueries.push(
      query(collection(db, 'users'), where('email', '==', user.email), limit(1))
    );
  }
  if (nipFromEmail) {
    candidateQueries.push(
      query(collection(db, 'users'), where('nip', '==', nipFromEmail), limit(1))
    );
    if (/^\d+$/.test(nipFromEmail)) {
      candidateQueries.push(
        query(collection(db, 'users'), where('nip', '==', Number(nipFromEmail)), limit(1))
      );
    }
  }

  for (const q of candidateQueries) {
    try {
      const snap = await getDocs(q);
      if (!snap.empty) {
        const matched = snap.docs[0];
        return { docId: matched.id, data: matched.data() as Record<string, unknown> };
      }
    } catch {
      // Lanjut jika query ditolak rules
    }
  }

  // 4. Upaya terakhir jika list users diizinkan namun penulisan field memakai spasi/huruf besar
  try {
    const allSnap = await getDocs(collection(db, 'users'));
    const targetEmail = (user.email || '').trim().toLowerCase();
    const targetNip = (nipFromEmail || '').trim().toLowerCase();
    for (const d of allSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const docUid = String(data.uid ?? '').trim();
      const docEmail = String(data.email ?? data.Email ?? '').trim().toLowerCase();
      const docNip = String(data.nip ?? data.NIP ?? data.Nip ?? '').trim().toLowerCase();
      if (
        d.id === user.uid ||
        (targetNip && d.id.toLowerCase() === targetNip) ||
        docUid === user.uid ||
        (targetEmail && docEmail === targetEmail) ||
        (targetNip && docNip === targetNip)
      ) {
        return { docId: d.id, data };
      }
    }
  } catch {
    // Abaikan jika list users dibatasi oleh rules
  }

  return null;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const isBootstrapAdmin =
    user.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase() &&
    user.emailVerified;
  const nipFromEmail = user.email?.toLowerCase().endsWith('@kebun.local')
    ? user.email.replace(/@kebun\.local$/i, '')
    : undefined;

  try {
    const existingMatch = await findExistingUserDoc(user, nipFromEmail);
    if (existingMatch) {
      const normalized = normalizeUserProfile(
        existingMatch.docId,
        existingMatch.data,
        user.email,
        user.uid
      );

      // Jika dokumen ditemukan dari Auto-ID / ID NIP di Start collection, coba sinkronkan juga ke users/{uid}
      // agar Firestore rules berbasis users/$(request.auth.uid) tetap mengenali role pengguna tersebut.
      if (existingMatch.docId !== user.uid) {
        try {
          await setDoc(
            userRef,
            {
              uid: user.uid,
              nama: normalized.nama,
              displayName: normalized.nama,
              ...(normalized.nip ? { nip: normalized.nip } : {}),
              email: normalized.email || user.email || '',
              role: normalized.role,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          normalized.docId = user.uid;
        } catch {
          // Jika rules menolak pembuatan users/{uid}, tetap kembalikan nama & role hasil pembacaan database
        }
      }

      return normalized;
    }

    const defaultRole: UserRole = isBootstrapAdmin ? 'admin' : 'staff';
    const nama = (
      user.displayName ||
      (nipFromEmail ? `Pekerja ${nipFromEmail}` : user.email?.split('@')[0]) ||
      'Pekerja Kebun'
    )
      .trim()
      .slice(0, FIELD_LIMITS.displayNameMax);
    const email = (user.email || 'petugas@kebun.local')
      .trim()
      .slice(0, FIELD_LIMITS.emailMax);

    const profilePayload: Record<string, unknown> = {
      uid: user.uid,
      nama,
      displayName: nama,
      email,
      role: defaultRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (nipFromEmail) {
      profilePayload.nip = nipFromEmail;
    }

    try {
      await raceOfflineSafeWrite(
        setDoc(userRef, profilePayload),
        OperationType.CREATE,
        path
      );
    } catch {
      // Tetap lanjutkan sesi dengan profil lokal bila pembuatan otomatis dibatasi rules
    }

    return {
      uid: user.uid,
      docId: user.uid,
      nama,
      displayName: nama,
      nip: nipFromEmail,
      email,
      role: defaultRole,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('offline') || error.message.includes('Failed to get document'))
    ) {
      return normalizeUserProfile(
        user.uid,
        {
          nama: user.displayName || undefined,
          role: isBootstrapAdmin ? 'admin' : 'staff',
        },
        user.email,
        user.uid
      );
    }
    return normalizeUserProfile(
      user.uid,
      {
        nama: user.displayName || undefined,
        role: isBootstrapAdmin ? 'admin' : 'staff',
      },
      user.email,
      user.uid
    );
  }
}

export function subscribeCurrentUserProfile(
  docId: string,
  authUid: string,
  onData: (profile: UserProfile | null) => void,
  fallbackEmail?: string | null,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `users/${docId}`;
  return onSnapshot(
    doc(db, 'users', docId),
    (snap) => {
      if (snap.exists()) {
        onData(
          normalizeUserProfile(
            snap.id,
            snap.data() as Record<string, unknown>,
            fallbackEmail,
            authUid
          )
        );
      } else {
        onData(null);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (structuredError) {
        if (onError) {
          onError(structuredError as Error);
        } else {
          throw structuredError;
        }
      }
    }
  );
}

export function subscribeAllUsers(
  onData: (users: UserProfile[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'users';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const items = snapshot.docs.map((d) =>
        normalizeUserProfile(d.id, d.data() as Record<string, unknown>)
      );
      items.sort((a, b) =>
        (a.nama || a.displayName || '').localeCompare(b.nama || b.displayName || '', 'id')
      );
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (structuredError) {
        if (onError) {
          onError(structuredError as Error);
        } else {
          throw structuredError;
        }
      }
    }
  );
}

export async function updateUserRole(targetUid: string, role: UserRole) {
  const path = `users/${targetUid}`;
  return raceOfflineSafeWrite(
    updateDoc(doc(db, 'users', targetUid), {
      role,
      updatedAt: serverTimestamp(),
    }),
    OperationType.UPDATE,
    path
  );
}

function mapHarvestProgramDoc(docSnap: QueryDocumentSnapshot): HarvestProgram {
  const data = docSnap.data() as Partial<HarvestProgram>;
  const rawStatus = String(data.status || 'berjalan').toLowerCase();
  return {
    id: docSnap.id,
    kebunId: 'kebun-utama',
    namaRombongan: data.namaRombongan || 'Rombongan',
    vendor:
      typeof data.vendor === 'string' && data.vendor.trim()
        ? data.vendor.trim()
        : undefined,
    nomorPetak: data.nomorPetak || '-',
    kodeAncakan: data.kodeAncakan || '-',
    tanggalMulai: data.tanggalMulai || getDefaultDateTimeLocal(0),
    status: rawStatus === 'selesai' ? 'selesai' : 'berjalan',
    catatan: data.catatan,
    createdByUid: data.createdByUid || '',
    createdByName: data.createdByName || 'Pengawas',
    completedByUid: data.completedByUid,
    completedByName: data.completedByName,
    completedAt: data.completedAt,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    hasPendingWrites: docSnap.metadata.hasPendingWrites,
    fromCache: docSnap.metadata.fromCache,
  };
}

function sortHarvestPrograms(items: HarvestProgram[]): HarvestProgram[] {
  // Urutkan: program berjalan di atas (mulai terlama di paling atas agar overdue/hari-3 menonjol),
  // kemudian program selesai di bawah (terbaru lebih dulu).
  return [...items].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'berjalan' ? -1 : 1;
    }
    if (a.status === 'berjalan') {
      return new Date(a.tanggalMulai).getTime() - new Date(b.tanggalMulai).getTime();
    }
    return new Date(b.tanggalMulai).getTime() - new Date(a.tanggalMulai).getTime();
  });
}

export function subscribeHarvestPrograms(
  onData: (programs: HarvestProgram[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'harvest_programs';
  const q = collection(db, path);

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const items = sortHarvestPrograms(
        snapshot.docs.map((docSnap) => mapHarvestProgramDoc(docSnap))
      );
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (structuredError) {
        if (onError) {
          onError(structuredError as Error);
        } else {
          throw structuredError;
        }
      }
    }
  );
}

export async function refreshHarvestProgramsFromServer(
  timeoutMs = 8000
): Promise<HarvestProgram[]> {
  const path = 'harvest_programs';
  const q = collection(db, path);
  let timerId: ReturnType<typeof setTimeout> | undefined;

  try {
    const snapshot = await Promise.race([
      getDocsFromServer(q),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error('NETWORK_TIMEOUT'));
        }, timeoutMs);
      }),
    ]);
    return sortHarvestPrograms(
      snapshot.docs.map((docSnap) => mapHarvestProgramDoc(docSnap))
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'NETWORK_TIMEOUT') {
      throw error;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

export async function createHarvestProgram(
  input: {
    namaRombongan: string;
    vendor: string;
    nomorPetak: string;
    kodeAncakan: string;
    tanggalMulai: string;
    catatan?: string;
  },
  actor: { uid: string; displayName: string }
): Promise<{ id: string; queuedOffline: boolean }> {
  const clean = sanitizeHarvestPayload(input);
  const id = generateProgramId();
  const path = `harvest_programs/${id}`;

  const payload: Record<string, unknown> = {
    id,
    kebunId: KEBUN_ID,
    namaRombongan: clean.namaRombongan,
    vendor: clean.vendor,
    nomorPetak: clean.nomorPetak,
    kodeAncakan: clean.kodeAncakan,
    tanggalMulai: clean.tanggalMulai,
    status: 'berjalan' as ProgramStatus,
    createdByUid: actor.uid,
    createdByName: actor.displayName.trim().slice(0, FIELD_LIMITS.createdByNameMax) || 'Pengawas',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (clean.catatan) {
    payload.catatan = clean.catatan;
  }

  const res = await raceOfflineSafeWrite(
    setDoc(doc(db, 'harvest_programs', id), payload),
    OperationType.CREATE,
    path
  );

  return { id, queuedOffline: res.queuedOffline };
}

export async function completeHarvestProgram(
  programId: string,
  actor: { uid: string; displayName: string }
): Promise<{ queuedOffline: boolean }> {
  const path = `harvest_programs/${programId}`;
  return raceOfflineSafeWrite(
    updateDoc(doc(db, 'harvest_programs', programId), {
      status: 'selesai',
      completedByUid: actor.uid,
      completedByName: actor.displayName.trim().slice(0, FIELD_LIMITS.completedByNameMax) || 'Pengawas',
      completedAt: getDefaultDateTimeLocal(),
      updatedAt: serverTimestamp(),
    }),
    OperationType.UPDATE,
    path
  );
}

export async function updateHarvestProgram(
  programId: string,
  input: {
    namaRombongan: string;
    vendor: string;
    nomorPetak: string;
    kodeAncakan: string;
    tanggalMulai: string;
    catatan?: string;
    status?: ProgramStatus;
  },
  actor: { uid: string; displayName: string }
): Promise<{ queuedOffline: boolean }> {
  const clean = sanitizeHarvestPayload(input);
  const path = `harvest_programs/${programId}`;

  const updates: Record<string, unknown> = {
    namaRombongan: clean.namaRombongan,
    vendor: clean.vendor,
    nomorPetak: clean.nomorPetak,
    kodeAncakan: clean.kodeAncakan,
    tanggalMulai: clean.tanggalMulai,
    catatan: clean.catatan || deleteField(),
    updatedAt: serverTimestamp(),
  };

  if (input.status === 'selesai') {
    updates.status = 'selesai';
    updates.completedByUid = actor.uid;
    updates.completedByName =
      actor.displayName.trim().slice(0, FIELD_LIMITS.completedByNameMax) || 'Admin';
    updates.completedAt = getDefaultDateTimeLocal();
  } else if (input.status === 'berjalan') {
    updates.status = 'berjalan';
    updates.completedByUid = deleteField();
    updates.completedByName = deleteField();
    updates.completedAt = deleteField();
  }

  return raceOfflineSafeWrite(
    updateDoc(doc(db, 'harvest_programs', programId), updates),
    OperationType.UPDATE,
    path
  );
}

export async function deleteHarvestProgram(
  programId: string
): Promise<{ queuedOffline: boolean }> {
  const path = `harvest_programs/${programId}`;
  return raceOfflineSafeWrite(
    deleteDoc(doc(db, 'harvest_programs', programId)),
    OperationType.DELETE,
    path
  );
}
