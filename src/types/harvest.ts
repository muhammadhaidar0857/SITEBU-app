import { NO_BLOK_OPTIONS, REGISTERED_PETAK_SET } from '../data/noBlokOptions';

export { NO_BLOK_OPTIONS };

export type UserRole = 'pengawas' | 'mandor' | 'admin' | 'staff';

export type ProgramStatus = 'berjalan' | 'selesai';

export type DeadlineStage = 'normal' | 'peringatan' | 'terlambat' | 'selesai';

export interface UserProfile {
  uid: string;
  docId?: string;
  nama?: string;
  displayName?: string;
  nip?: string;
  email?: string;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HarvestProgram {
  id: string;
  kebunId: 'kebun-utama';
  namaRombongan: string;
  vendor?: string;
  nomorPetak: string;
  kodeAncakan: string;
  tanggalMulai: string;
  status: ProgramStatus;
  catatan?: string;
  createdByUid: string;
  createdByName: string;
  completedByUid?: string;
  completedByName?: string;
  completedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  // Metadata dari Firestore local cache untuk menandai item yang menunggu sinyal
  hasPendingWrites?: boolean;
  fromCache?: boolean;
}

export interface DeadlineInfo {
  stage: DeadlineStage;
  hariKe: number;
  elapsedHours: number;
  statusLabel: string;
  durationLabel: string;
  warningMessage: string | null;
}

// Konstanta sinkron dengan firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  idMax: 128,
  displayNameMax: 100,
  emailMax: 150,
  namaRombonganMax: 100,
  vendorMax: 100,
  nomorPetakMax: 50,
  kodeAncakanMax: 50,
  tanggalMulaiMin: 16,
  tanggalMulaiMax: 40,
  catatanMax: 300,
  createdByNameMax: 100,
  completedByNameMax: 100,
} as const;

export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?Z?)?$/;
export const ADMIN_BOOTSTRAP_EMAIL = 'muhammadhaidar0857@gmail.com';
export const DAY3_WARNING_TEXT =
  'PERINGATAN HARI KE-3: Segera selesaikan ancakan dan petak ini hari ini!';
export const ROMBONGAN_30H_WARNING_TEXT =
  'PERINGATAN ROMBONGAN (> 30 JAM): Segera selesaikan tebangan sebelum melewati batas 36 jam!';
export const ROMBONGAN_36H_OVERDUE_TEXT =
  'TERLAMBAT (> 36 JAM): Rombongan telah melewati batas waktu maksimal 36 jam!';

export const VENDOR_OPTIONS = [
  'Tauvik Ambarawa',
  'Gatot Susilo',
  'Daniel Sauleca Nugraha',
  'Panjang Susilo',
  'Suparsih',
  'Rian Afandi',
  'Havit Maulana',
] as const;

export const KEPALA_ROMBONG_OPTIONS = [
  'Abidin',
  'Agus Saputra',
  'Ahmat Kambali',
  'Alnizom',
  'Andi Sutaryo',
  'Asianto',
  'Atip Aadi',
  'Budi Riswanto',
  'Budi Suntoro',
  'Budiyono',
  'Deden',
  'Depit Setiawan',
  'Erwinsyah',
  'Faidim Efendi',
  'Giyarno',
  'Giyono',
  'Hamit Hambali',
  'Harsono',
  'Herman',
  'Heruwanto',
  'I Nyoman Wirat',
  'Jaenudin',
  'Jainal',
  'Jumadi',
  'Ketut Adi',
  'Komari',
  "M'Subhan",
  'Made Sukanta',
  'Mirmo',
  'Nanang',
  'Nanang S',
  'Ngadimin',
  'Nurhadi',
  'Paiman',
  'Prio Suarno',
  'Priyono',
  'Rani',
  'Riyono',
  'Ruwanto',
  'Samsuri',
  'Sarwan',
  'Satam',
  'Sugiman',
  'Sugiyanto',
  'Suhardi',
  'Sukaryoto',
  'Sukirno',
  'Sumali',
  'Sumijan',
  'Sunandar',
  'Sunaryo',
  'Supardi',
  'Supeihatin',
  'Suprianto',
  'Suyono',
  'Teguh Santoso',
  'Thomas Andrian',
  'Toha',
  'Tukino',
  'Usman',
  'Wagiyanto',
  'Wahyudi',
  'Waras',
  'Wastono',
  'Wisnu Irawan',
  'Yatno',
  'Yunus',
  'Yusuf',
] as const;

const REGISTERED_ROMBONGAN_SET = new Set(
  KEPALA_ROMBONG_OPTIONS.map((name) => name.trim().toLowerCase())
);

export function isRegisteredRombongan(name: string | undefined | null): boolean {
  const normalized = (name ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return REGISTERED_ROMBONGAN_SET.has(normalized);
}

export const UNREGISTERED_ROMBONGAN_TEXT_CLASS =
  'text-sky-600 underline decoration-sky-500 decoration-2 underline-offset-4';

export function isRegisteredPetak(petak: string | undefined | null): boolean {
  const normalized = (petak ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!normalized) return false;
  return REGISTERED_PETAK_SET.has(normalized);
}

export const UNREGISTERED_PETAK_TEXT_CLASS =
  'text-sky-600 underline decoration-sky-500 decoration-2 underline-offset-4';

export function calculateDeadlineInfo(
  tanggalMulai: string,
  status: ProgramStatus,
  now: Date = new Date()
): DeadlineInfo {
  const startMs = new Date(tanggalMulai).getTime();
  const safeStartMs = Number.isNaN(startMs) ? now.getTime() : startMs;
  const diffMs = Math.max(0, now.getTime() - safeStartMs);
  const elapsedHours = Math.floor(diffMs / (1000 * 60 * 60));
  const hariKe = Math.floor(elapsedHours / 24) + 1;

  if (status === 'selesai') {
    return {
      stage: 'selesai',
      hariKe,
      elapsedHours,
      statusLabel: 'SELESAI',
      durationLabel: `Selesai pada Hari ke-${hariKe}`,
      warningMessage: null,
    };
  }

  if (hariKe <= 2) {
    return {
      stage: 'normal',
      hariKe,
      elapsedHours,
      statusLabel: `NORMAL · HARI KE-${hariKe}`,
      durationLabel: `${elapsedHours} jam berjalan`,
      warningMessage: null,
    };
  }

  if (hariKe === 3) {
    const remainingHours = Math.max(0, 72 - elapsedHours);
    return {
      stage: 'peringatan',
      hariKe: 3,
      elapsedHours,
      statusLabel: 'HARI KE-3 (BATAS AKHIR)',
      durationLabel: `${elapsedHours} jam berjalan · Sisa ${remainingHours} jam`,
      warningMessage: DAY3_WARNING_TEXT,
    };
  }

  const overdueHours = elapsedHours - 72;
  const overdueDays = Math.floor(overdueHours / 24);
  return {
    stage: 'terlambat',
    hariKe,
    elapsedHours,
    statusLabel: 'TERLAMBAT (OVERDUE)',
    durationLabel:
      overdueDays >= 1
        ? `Lewat ${overdueDays} hari ${overdueHours % 24} jam (Hari ke-${hariKe})`
        : `Lewat ${overdueHours} jam dari batas 3 hari`,
    warningMessage: null,
  };
}

export function calculateRombonganDeadlineInfo(
  tanggalMulai: string,
  status: ProgramStatus,
  now: Date = new Date(),
  completedAt?: string
): DeadlineInfo {
  const startMs = new Date(tanggalMulai).getTime();
  const safeStartMs = Number.isNaN(startMs) ? now.getTime() : startMs;

  let endMs = now.getTime();
  if (status === 'selesai' && completedAt) {
    const compMs = new Date(completedAt).getTime();
    if (!Number.isNaN(compMs)) {
      endMs = compMs;
    }
  }

  const diffMs = Math.max(0, endMs - safeStartMs);
  const elapsedHoursFloat = diffMs / (1000 * 60 * 60);
  const elapsedHours = Math.floor(elapsedHoursFloat);
  const elapsedMinutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const hariKe = Math.floor(elapsedHours / 24) + 1;

  if (status === 'selesai') {
    return {
      stage: 'selesai',
      hariKe,
      elapsedHours,
      statusLabel: 'SELESAI',
      durationLabel: `Selesai dalam ${elapsedHours} jam ${elapsedMinutes} mnt`,
      warningMessage: null,
    };
  }

  if (elapsedHoursFloat < 30) {
    return {
      stage: 'normal',
      hariKe,
      elapsedHours,
      statusLabel: `HIJAU (< 30 JAM) · ${elapsedHours} JAM`,
      durationLabel: `${elapsedHours} jam ${elapsedMinutes} mnt berjalan (Target < 36 jam)`,
      warningMessage: null,
    };
  }

  if (elapsedHoursFloat < 36) {
    const remainingMs = Math.max(0, 36 * 60 * 60 * 1000 - diffMs);
    const remHours = Math.floor(remainingMs / (1000 * 60 * 60));
    const remMins = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
    return {
      stage: 'peringatan',
      hariKe,
      elapsedHours,
      statusLabel: 'PERINGATAN (30–36 JAM)',
      durationLabel: `${elapsedHours} jam ${elapsedMinutes} mnt berjalan · Sisa ${remHours} jam ${remMins} mnt (< 36 jam)`,
      warningMessage: ROMBONGAN_30H_WARNING_TEXT,
    };
  }

  const overdueMs = Math.max(0, diffMs - 36 * 60 * 60 * 1000);
  const ovHours = Math.floor(overdueMs / (1000 * 60 * 60));
  const ovMins = Math.floor((overdueMs % (1000 * 60 * 60)) / (1000 * 60));
  return {
    stage: 'terlambat',
    hariKe,
    elapsedHours,
    statusLabel: 'TERLAMBAT (> 36 JAM)',
    durationLabel: `Lewat ${ovHours} jam ${ovMins} mnt dari batas 36 jam (${elapsedHours} jam berjalan)`,
    warningMessage: ROMBONGAN_36H_OVERDUE_TEXT,
  };
}

export function getDefaultDateTimeLocal(offsetHours = 0): string {
  const date = new Date(Date.now() + offsetHours * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function formatDateTimeID(isoOrLocal: string): string {
  const date = new Date(isoOrLocal);
  if (Number.isNaN(date.getTime())) return isoOrLocal;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function sanitizeHarvestPayload(input: {
  namaRombongan: string;
  vendor: string;
  nomorPetak: string;
  kodeAncakan: string;
  tanggalMulai: string;
  catatan?: string;
}) {
  const namaRombongan = input.namaRombongan.trim().slice(0, FIELD_LIMITS.namaRombonganMax);
  const vendor = input.vendor.trim().slice(0, FIELD_LIMITS.vendorMax);
  const nomorPetak = input.nomorPetak.trim().toUpperCase().slice(0, FIELD_LIMITS.nomorPetakMax);
  const kodeAncakan = input.kodeAncakan.trim().toUpperCase().slice(0, FIELD_LIMITS.kodeAncakanMax);
  const tanggalMulai = input.tanggalMulai.trim().slice(0, FIELD_LIMITS.tanggalMulaiMax);
  const catatan = (input.catatan ?? '').trim().slice(0, FIELD_LIMITS.catatanMax);

  if (!namaRombongan) throw new Error('Nama Rombongan wajib diisi.');
  if (!vendor) throw new Error('Nama Vendor wajib diisi.');
  if (!nomorPetak) throw new Error('Nomor Petak wajib diisi.');
  if (!kodeAncakan) throw new Error('Kode Ancakan wajib diisi.');
  if (!DATETIME_REGEX.test(tanggalMulai)) {
    throw new Error('Format Tanggal/Jam Mulai tidak valid (gunakan pemilih tanggal & jam).');
  }

  return {
    namaRombongan,
    vendor,
    nomorPetak,
    kodeAncakan,
    tanggalMulai,
    catatan,
  };
}

export function generateProgramId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `prg_${ts}_${rand}`;
}
