import React, { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  calculateDeadlineInfo,
  formatDateTimeID,
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
  UserRole,
} from '../types/harvest';

interface ProgramCardProps {
  program: HarvestProgram;
  effectiveRole: UserRole;
  currentUserId: string;
  now: Date;
  onComplete: (program: HarvestProgram) => Promise<void>;
  onEdit?: (program: HarvestProgram) => void;
  onDelete?: (program: HarvestProgram) => void;
}

export const ProgramCard: React.FC<ProgramCardProps> = ({
  program,
  effectiveRole,
  currentUserId,
  now,
  onComplete,
  onEdit,
  onDelete,
}) => {
  const [confirmingComplete, setConfirmingComplete] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const deadline = calculateDeadlineInfo(program.tanggalMulai, program.status, now);

  const canComplete =
    program.status === 'berjalan' &&
    (effectiveRole === 'pengawas' ||
      effectiveRole === 'mandor' ||
      effectiveRole === 'admin');
  const canEdit =
    effectiveRole === 'admin' ||
    ((effectiveRole === 'pengawas' || effectiveRole === 'mandor') &&
      program.status === 'berjalan' &&
      program.createdByUid === currentUserId);
  const canDelete = effectiveRole === 'admin';

  const containerStyle =
    deadline.stage === 'normal'
      ? 'border-2 border-emerald-700 bg-emerald-50'
      : deadline.stage === 'peringatan'
      ? 'border-2 border-yellow-600 bg-yellow-50'
      : deadline.stage === 'terlambat'
      ? 'border-2 border-red-800 bg-red-50'
      : 'border-2 border-slate-300 bg-white';

  const headerBarStyle =
    deadline.stage === 'normal'
      ? 'bg-emerald-700 text-white'
      : deadline.stage === 'peringatan'
      ? 'bg-yellow-400 text-slate-950'
      : deadline.stage === 'terlambat'
      ? 'bg-red-800 text-white'
      : 'bg-slate-800 text-white';

  const handleConfirmComplete = async () => {
    setSubmitting(true);
    try {
      await onComplete(program);
      setConfirmingComplete(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <article className={`rounded-2xl overflow-hidden flex flex-col justify-between ${containerStyle}`}>
      {/* Header status strip */}
      <div className={`px-4 py-2.5 flex items-center justify-between gap-2 ${headerBarStyle}`}>
        <div className="flex items-center gap-2 min-w-0">
          {deadline.stage === 'normal' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
          {deadline.stage === 'peringatan' && <AlertTriangle className="h-4 w-4 shrink-0" />}
          {deadline.stage === 'terlambat' && <AlertOctagon className="h-4 w-4 shrink-0" />}
          {deadline.stage === 'selesai' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span className="text-xs sm:text-sm font-extrabold tracking-wide truncate">
            {deadline.statusLabel}
          </span>
        </div>

        <span className="font-mono-tabular text-xs font-bold whitespace-nowrap shrink-0">
          Hari ke-{deadline.hariKe}
        </span>
      </div>

      {/* Body */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          {/* Indikator sinkronisasi offline per item */}
          {program.hasPendingWrites && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border-2 border-amber-800 bg-amber-200 px-3 py-2 text-xs sm:text-sm font-extrabold text-slate-950">
              <CloudOff className="h-4 w-4 shrink-0" />
              <span>Menunggu Sinyal · Tersimpan Lokal</span>
            </div>
          )}

          {/* Peringatan wajib Hari ke-3 */}
          {deadline.warningMessage && (
            <div className="mb-3 rounded-xl border-2 border-yellow-700 bg-yellow-200 px-3.5 py-2.5 text-sm font-extrabold text-slate-950 leading-snug">
              {deadline.warningMessage}
            </div>
          )}

          {/* Identitas Utama Rombongan, Vendor, Petak & Ancakan */}
          <div className="flex flex-col gap-0.5">
            <h3
              className={`text-xl sm:text-2xl font-extrabold tracking-tight ${
                !isRegisteredRombongan(program.namaRombongan)
                  ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                  : 'text-slate-950'
              }`}
            >
              {program.namaRombongan}
            </h3>
            {program.vendor && (
              <p className="text-xs sm:text-sm font-extrabold text-slate-700">
                Vendor: {program.vendor}
              </p>
            )}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-3 rounded-xl border border-slate-900/15 bg-white/80 p-3">
            <div>
              <p className="text-xs font-bold text-slate-600">Nomor Petak</p>
              <p
                className={`mt-0.5 font-mono-tabular text-base sm:text-lg font-extrabold ${
                  program.nomorPetak !== '-' && !isRegisteredPetak(program.nomorPetak)
                    ? UNREGISTERED_PETAK_TEXT_CLASS
                    : 'text-slate-950'
                }`}
              >
                {program.nomorPetak}
              </p>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-600">Kode Ancakan</p>
              <p className="mt-0.5 font-mono-tabular text-base sm:text-lg font-extrabold text-slate-950">
                {program.kodeAncakan}
              </p>
            </div>
          </div>

          {/* Metadata unboxed dengan pemisah titik tengah */}
          <div className="mt-3 space-y-1.5 text-sm font-semibold text-slate-800">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-700 shrink-0" />
              <span className="font-mono-tabular">
                Mulai: {formatDateTimeID(program.tanggalMulai)}
              </span>
            </div>
            <p className="text-xs sm:text-sm font-bold text-slate-700 tabular-nums">
              {deadline.durationLabel} · Pengawas: {program.createdByName}
            </p>
            {program.catatan && (
              <p className="pt-1 text-sm font-medium text-slate-800">
                Catatan: {program.catatan}
              </p>
            )}
            {program.status === 'selesai' && program.completedAt && (
              <p className="pt-1 text-xs font-bold text-emerald-900">
                Diselesaikan oleh {program.completedByName || 'Pengawas'} ·{' '}
                {formatDateTimeID(program.completedAt)}
              </p>
            )}
          </div>
        </div>

        {/* Tombol Aksi Besar Kontras Tinggi */}
        {(canComplete || canEdit || canDelete) && (
          <div className="pt-2 border-t border-slate-900/10 space-y-2">
            {canComplete && !confirmingComplete && (
              <button
                type="button"
                onClick={() => setConfirmingComplete(true)}
                className="w-full min-h-[52px] rounded-xl bg-slate-950 px-4 py-3 text-base font-extrabold text-white hover:bg-slate-800 active:scale-[0.98] transition-all cursor-pointer"
              >
                Selesaikan Tebangan
              </button>
            )}

            {canComplete && confirmingComplete && (
              <div className="rounded-xl border-2 border-slate-900 bg-white p-3 space-y-2">
                <p className="text-sm font-extrabold text-slate-950">
                  Pastikan petak {program.nomorPetak} / ancakan {program.kodeAncakan} sudah selesai?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmingComplete(false)}
                    disabled={submitting}
                    className="min-h-[48px] rounded-xl border-2 border-slate-900 bg-white px-3 py-2 text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmComplete}
                    disabled={submitting}
                    className="min-h-[48px] rounded-xl bg-emerald-700 px-3 py-2 text-sm font-extrabold text-white hover:bg-emerald-800 cursor-pointer"
                  >
                    {submitting ? 'Menyimpan...' : 'Ya, Selesai'}
                  </button>
                </div>
              </div>
            )}

            {(canEdit || canDelete) && (
              <div className="flex items-center gap-2">
                {canEdit && onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(program)}
                    className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-slate-900 bg-white px-3 py-2 text-sm font-bold text-slate-950 hover:bg-slate-100 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4 shrink-0" />
                    <span>Edit</span>
                  </button>
                )}
                {canDelete && onDelete && (
                  <button
                    type="button"
                    onClick={() => onDelete(program)}
                    className="min-h-[46px] min-w-[46px] inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-red-800 bg-white px-3 py-2 text-sm font-bold text-red-800 hover:bg-red-100 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
