import React, { useState } from 'react';
import { Copy, Pencil, RotateCw, Search, ShieldAlert, Trash2, Users } from 'lucide-react';
import { MONITORING_TEBANG_RULES_SNIPPET } from '../lib/firebase';
import {
  calculateDeadlineInfo,
  formatDateTimeID,
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
  UserProfile,
  UserRole,
} from '../types/harvest';
import { ExportReportSection } from './ExportReportSection';

interface AdminPanelProps {
  programs: HarvestProgram[];
  users: UserProfile[];
  currentUserId: string;
  currentUserEmail?: string | null;
  currentUserNip?: string;
  currentUserDocId?: string;
  now: Date;
  onEditProgram: (program: HarvestProgram) => void;
  onDeleteProgram: (program: HarvestProgram) => Promise<void>;
  onUpdateUserRole: (uid: string, role: UserRole) => Promise<void>;
  onRetrySync?: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  programs,
  users,
  currentUserId,
  currentUserEmail,
  currentUserNip,
  currentUserDocId,
  now,
  onEditProgram,
  onDeleteProgram,
  onUpdateUserRole,
  onRetrySync,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<HarvestProgram | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [updatingRoleUid, setUpdatingRoleUid] = useState<string | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);

  const filteredPrograms = programs.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.namaRombongan.toLowerCase().includes(q) ||
      (p.vendor || '').toLowerCase().includes(q) ||
      p.nomorPetak.toLowerCase().includes(q) ||
      p.kodeAncakan.toLowerCase().includes(q) ||
      p.createdByName.toLowerCase().includes(q)
    );
  });

  const confirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteProgram(confirmDeleteTarget);
      setConfirmDeleteTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        setConfirmDeleteTarget(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setDeleteError('Gagal menghapus program tebang. Coba lagi.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleRoleChange = async (uid: string, role: UserRole) => {
    setUpdatingRoleUid(uid);
    try {
      await onUpdateUserRole(uid, role);
    } catch {
      // Ditangani oleh handler parent
    } finally {
      setUpdatingRoleUid(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Bagian 1: Export Laporan CSV (Khusus Admin & Staff) */}
      <ExportReportSection
        programs={programs}
        users={users}
        currentUserId={currentUserId}
        currentUserNip={currentUserNip}
        now={now}
      />

      {/* Bagian 2: Kelola Data Program Tebang */}
      <section className="rounded-3xl border-2 border-slate-900 bg-white p-5 sm:p-6">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950">
            Kelola Data Program Tebang
          </h2>
          <p className="mt-1 text-sm font-medium text-slate-700 tabular-nums">
            Total {filteredPrograms.length} program tercatat
          </p>
        </div>

        <div className="mt-5 relative">
          <Search className="h-5 w-5 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari rombongan, vendor, nomor petak, kode ancakan, atau pengawas..."
            className="w-full min-h-[50px] rounded-xl border-2 border-slate-900 bg-slate-50 pl-12 pr-4 py-2.5 text-sm sm:text-base font-semibold text-slate-950 placeholder:text-slate-500 focus:bg-white focus:border-emerald-700 focus:outline-none"
          />
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-slate-900 text-xs font-extrabold text-slate-700">
                <th className="py-3 pr-4">Rombongan &amp; Vendor</th>
                <th className="py-3 pr-4">Petak / Ancakan</th>
                <th className="py-3 pr-4">Mulai Tebang</th>
                <th className="py-3 pr-4">Batas 3 Hari</th>
                <th className="py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredPrograms.map((p) => {
                const deadline = calculateDeadlineInfo(p.tanggalMulai, p.status, now);
                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3.5 pr-4 font-bold text-slate-950">
                      <div
                        className={
                          !isRegisteredRombongan(p.namaRombongan)
                            ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                            : undefined
                        }
                      >
                        {p.namaRombongan}
                      </div>
                      <div className="text-xs font-medium text-slate-600">
                        {p.vendor ? `Vendor: ${p.vendor} · ` : ''}Input: {p.createdByName}
                        {p.hasPendingWrites ? ' · Menunggu Sinyal' : ''}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 font-mono-tabular font-bold text-slate-950 whitespace-nowrap">
                      <span
                        className={
                          p.nomorPetak !== '-' && !isRegisteredPetak(p.nomorPetak)
                            ? UNREGISTERED_PETAK_TEXT_CLASS
                            : undefined
                        }
                      >
                        {p.nomorPetak}
                      </span>{' '}
                      / {p.kodeAncakan}
                    </td>
                    <td className="py-3.5 pr-4 font-mono-tabular text-xs sm:text-sm font-semibold text-slate-800 whitespace-nowrap">
                      {formatDateTimeID(p.tanggalMulai)}
                    </td>
                    <td className="py-3.5 pr-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-extrabold ${
                          deadline.stage === 'normal'
                            ? 'text-emerald-800'
                            : deadline.stage === 'peringatan'
                            ? 'text-orange-800'
                            : deadline.stage === 'terlambat'
                            ? 'text-red-800'
                            : 'text-slate-600'
                        }`}
                      >
                        {deadline.statusLabel}
                      </span>
                    </td>
                    <td className="py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onEditProgram(p)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setConfirmDeleteTarget(p);
                          }}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border-2 border-red-800 bg-white px-3 py-1.5 text-xs font-extrabold text-red-800 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredPrograms.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm font-semibold text-slate-600">
                    Tidak ada data program tebang yang cocok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bagian 2: Kelola Role Pengguna (Pengawas / Admin / Staff) */}
      <section className="rounded-3xl border-2 border-slate-900 bg-white p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <Users className="h-6 w-6 text-emerald-800 shrink-0" />
          <div>
            <h2 className="text-xl font-extrabold text-slate-950">
              Kelola Role Tim Kebun
            </h2>
            <p className="text-sm font-medium text-slate-700">
              Atur hak akses Pengawas &amp; Mandor (input &amp; selesaikan), Staff (monitoring), dan Admin.
            </p>
          </div>
        </div>

        <div className="mt-5 divide-y divide-slate-200">
          {users.map((u) => {
            const isSelf = u.uid === currentUserId;
            return (
              <div
                key={u.uid}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-base font-extrabold text-slate-950">
                    {u.nama || u.displayName || 'Pekerja Kebun'} {isSelf ? '(Anda)' : ''}
                  </p>
                  <p className="text-xs font-medium text-slate-600">
                    {u.nip ? `NIP: ${u.nip}` : u.email || u.uid}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-300">
                  {(['pengawas', 'mandor', 'staff', 'admin'] as UserRole[]).map((roleOption) => {
                    const active = u.role === roleOption;
                    return (
                      <button
                        key={roleOption}
                        type="button"
                        disabled={updatingRoleUid === u.uid || (isSelf && roleOption !== 'admin')}
                        onClick={() => handleRoleChange(u.uid, roleOption)}
                        className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-extrabold capitalize transition-colors cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'bg-slate-950 text-white'
                            : 'text-slate-700 hover:bg-white hover:text-slate-950'
                        }`}
                      >
                        {roleOption}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {users.length === 0 && (
            <p className="py-6 text-sm font-semibold text-slate-600">
              Belum ada pengguna lain yang login ke aplikasi.
            </p>
          )}
        </div>
      </section>

      {/* Bagian 3: Aturan Keamanan Firestore (Selalu Tersedia untuk Admin) */}
      <section className="rounded-3xl border-2 border-slate-900 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <ShieldAlert className="h-6 w-6 text-emerald-800 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-extrabold text-slate-950">
              Aturan Keamanan Firestore (monitoring-tebang)
            </h2>
            <p className="mt-1 text-sm font-medium text-slate-700">
              Jika tombol <strong>Hapus</strong> atau perubahan role ditolak izin server, salin aturan terbaru di bawah ini (mendukung field <span className="font-mono-tabular font-bold">role</span> maupun <span className="font-mono-tabular font-bold">Role</span>), lalu buka tab <strong>Rules</strong> (di sebelah tab Data) pada{' '}
              <a
                href="https://console.firebase.google.com/project/monitoring-tebang/firestore/rules"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-extrabold text-emerald-900 hover:text-emerald-700"
              >
                Firebase Console &rarr; Firestore Database &rarr; Rules
              </a>
              , tempel dan klik <strong>Publish</strong>.
            </p>
            <p className="mt-1.5 text-xs font-semibold text-slate-700 font-mono-tabular">
              Akun: {currentUserEmail || '-'} · UID: {currentUserId} · NIP: {currentUserNip || '-'} · Doc ID Terdeteksi: {currentUserDocId || '-'}
            </p>
          </div>
        </div>

        <pre className="overflow-x-auto rounded-xl border-2 border-slate-900 bg-slate-950 p-3.5 font-mono-tabular text-xs text-emerald-200 leading-relaxed">
          {MONITORING_TEBANG_RULES_SNIPPET}
        </pre>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(MONITORING_TEBANG_RULES_SNIPPET);
              setCopiedRules(true);
              setTimeout(() => setCopiedRules(false), 3000);
            }}
            className="min-h-[48px] inline-flex items-center gap-2 rounded-xl border-2 border-slate-900 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
          >
            <Copy className="h-4 w-4" />
            <span>{copiedRules ? 'Rules Tersalin!' : 'Salin Firestore Rules'}</span>
          </button>

          {onRetrySync && (
            <button
              type="button"
              onClick={onRetrySync}
              className="min-h-[48px] inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-800 cursor-pointer"
            >
              <RotateCw className="h-4 w-4" />
              <span>Sinkronkan Profil &amp; Muat Ulang</span>
            </button>
          )}
        </div>
      </section>

      {/* Modal konfirmasi hapus */}
      {confirmDeleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border-2 border-red-800 bg-white p-6 shadow-xl">
            <h3 className="text-xl font-extrabold text-slate-950">
              Hapus Program Tebang?
            </h3>
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Data <strong>{confirmDeleteTarget.namaRombongan}</strong> ({confirmDeleteTarget.nomorPetak} / {confirmDeleteTarget.kodeAncakan}) akan dihapus permanen.
            </p>
            {deleteError && (
              <div className="mt-3 rounded-xl border-2 border-red-700 bg-red-50 p-3 text-xs font-bold text-red-900">
                {deleteError}
              </div>
            )}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDeleteTarget(null);
                }}
                disabled={deleting}
                className="min-h-[50px] rounded-xl border-2 border-slate-900 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="min-h-[50px] rounded-xl bg-red-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-red-800 cursor-pointer"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
