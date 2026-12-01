import React, { useMemo, useState } from 'react';
import { Calendar, Download, FileSpreadsheet, RotateCcw } from 'lucide-react';
import {
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
  UserProfile,
} from '../types/harvest';

export type CsvStatusFilter = 'semua' | 'berjalan' | 'terlambat' | 'selesai';

interface ExportReportSectionProps {
  programs: HarvestProgram[];
  users: UserProfile[];
  currentUserId: string;
  currentUserNip?: string;
  now: Date;
  showPreviewTable?: boolean;
}

export interface CsvReportRow {
  program: HarvestProgram;
  no: number;
  namaVendor: string;
  namaRombongan: string;
  nomorPetak: string;
  kodeAncakan: string;
  tanggalMulaiFormatted: string;
  tanggalSelesaiFormatted: string;
  durasiHari: number;
  statusKepatuhan: string;
  isTerlambatBerjalan: boolean;
  namaPengawas: string;
  nipPengawas: string;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatLocalYmd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatCsvDateTime(isoOrLocal?: string): string {
  if (!isoOrLocal) return '-';
  const date = new Date(isoOrLocal);
  if (Number.isNaN(date.getTime())) return '-';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()} ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}`;
}

function getProgramLocalDateYmd(isoOrLocal: string): string | null {
  const date = new Date(isoOrLocal);
  if (Number.isNaN(date.getTime())) {
    const match = isoOrLocal.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }
  return formatLocalYmd(date);
}

export function computeCsvDurationDays(
  program: HarvestProgram,
  now: Date
): number {
  const startMs = new Date(program.tanggalMulai).getTime();
  const safeStartMs = Number.isNaN(startMs) ? now.getTime() : startMs;

  let endMs = now.getTime();
  if (program.status === 'selesai' && program.completedAt) {
    const completedMs = new Date(program.completedAt).getTime();
    if (!Number.isNaN(completedMs)) {
      endMs = completedMs;
    }
  }

  const diffMs = Math.max(0, endMs - safeStartMs);
  return Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
}

export function computeComplianceStatus(
  status: HarvestProgram['status'],
  durasiHari: number
): string {
  if (status === 'selesai') {
    return durasiHari <= 3 ? 'Selesai Tepat Waktu' : 'Selesai Terlambat';
  }
  if (durasiHari > 3) {
    return 'Terlambat';
  }
  if (durasiHari === 3) {
    return 'Peringatan Hari ke-3';
  }
  return 'Berjalan Normal';
}

function extractNipFromEmail(email?: string | null): string | undefined {
  if (!email) return undefined;
  const trimmed = email.trim();
  if (trimmed.toLowerCase().endsWith('@kebun.local')) {
    return trimmed.replace(/@kebun\.local$/i, '');
  }
  return undefined;
}

function resolveSupervisorNip(
  program: HarvestProgram,
  users: UserProfile[],
  currentUserId: string,
  currentUserNip?: string
): string {
  const byUidOrDoc = users.find(
    (u) => u.uid === program.createdByUid || u.docId === program.createdByUid
  );
  if (byUidOrDoc) {
    const nip = byUidOrDoc.nip || extractNipFromEmail(byUidOrDoc.email);
    if (nip) return nip;
  }

  const creatorNameLower = (program.createdByName || '').trim().toLowerCase();
  if (creatorNameLower) {
    const byName = users.find(
      (u) =>
        (u.nama || '').trim().toLowerCase() === creatorNameLower ||
        (u.displayName || '').trim().toLowerCase() === creatorNameLower
    );
    if (byName) {
      const nip = byName.nip || extractNipFromEmail(byName.email);
      if (nip) return nip;
    }
  }

  if (program.createdByUid === currentUserId && currentUserNip) {
    return currentUserNip;
  }

  const pekerjaMatch = (program.createdByName || '').match(/^Pekerja\s+([A-Za-z0-9_-]+)$/i);
  if (pekerjaMatch?.[1]) {
    return pekerjaMatch[1];
  }

  return '-';
}

function escapeSemicolonCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const safe = str.replace(/"/g, '""');
  return `"${safe}"`;
}

export const ExportReportSection: React.FC<ExportReportSectionProps> = ({
  programs,
  users,
  currentUserId,
  currentUserNip,
  now,
  showPreviewTable = false,
}) => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<CsvStatusFilter>('semua');
  const [exportedFeedback, setExportedFeedback] = useState<string | null>(null);

  const dateFilteredPrograms = useMemo(() => {
    return programs.filter((p) => {
      const itemDate = getProgramLocalDateYmd(p.tanggalMulai);
      if (!itemDate) return true;
      if (startDate && itemDate < startDate) return false;
      if (endDate && itemDate > endDate) return false;
      return true;
    });
  }, [programs, startDate, endDate]);

  const statusCounts = useMemo(() => {
    let berjalan = 0;
    let terlambat = 0;
    let selesai = 0;
    for (const p of dateFilteredPrograms) {
      if (p.status === 'selesai') {
        selesai++;
      } else {
        berjalan++;
        const durasi = computeCsvDurationDays(p, now);
        if (durasi > 3) {
          terlambat++;
        }
      }
    }
    return {
      semua: dateFilteredPrograms.length,
      berjalan,
      terlambat,
      selesai,
    };
  }, [dateFilteredPrograms, now]);

  const reportRows: CsvReportRow[] = useMemo(() => {
    const matching = dateFilteredPrograms.filter((p) => {
      if (statusFilter === 'semua') return true;
      if (statusFilter === 'selesai') return p.status === 'selesai';
      if (statusFilter === 'berjalan') return p.status === 'berjalan';
      const durasi = computeCsvDurationDays(p, now);
      return p.status === 'berjalan' && durasi > 3;
    });

    return matching.map((p, index) => {
      const durasiHari = computeCsvDurationDays(p, now);
      const statusKepatuhan = computeComplianceStatus(p.status, durasiHari);
      return {
        program: p,
        no: index + 1,
        namaVendor: p.vendor || '-',
        namaRombongan: p.namaRombongan,
        nomorPetak: p.nomorPetak,
        kodeAncakan: p.kodeAncakan,
        tanggalMulaiFormatted: formatCsvDateTime(p.tanggalMulai),
        tanggalSelesaiFormatted:
          p.status === 'selesai' && p.completedAt
            ? formatCsvDateTime(p.completedAt)
            : '-',
        durasiHari,
        statusKepatuhan,
        isTerlambatBerjalan: p.status === 'berjalan' && durasiHari > 3,
        namaPengawas: p.createdByName || '-',
        nipPengawas: resolveSupervisorNip(p, users, currentUserId, currentUserNip),
      };
    });
  }, [dateFilteredPrograms, statusFilter, now, users, currentUserId, currentUserNip]);

  const todayFileStr = formatLocalYmd(now);
  const fileName = `Laporan_Program_Tebang_${todayFileStr}.csv`;
  const hasActiveFilter = Boolean(startDate || endDate || statusFilter !== 'semua');

  const handleResetFilters = () => {
    setStartDate('');
    setEndDate('');
    setStatusFilter('semua');
  };

  const handleExportCsv = () => {
    if (reportRows.length === 0) return;

    const headers = [
      'No',
      'Nama Vendor',
      'Nama Rombongan',
      'Nomor Petak',
      'Kode Ancakan',
      'Tanggal Mulai',
      'Tanggal Selesai',
      'Durasi Hari',
      'Status Kepatuhan',
      'Nama Pengawas',
      'NIP Pengawas',
    ];

    const dataLines = reportRows.map((row) =>
      [
        row.no,
        row.namaVendor,
        row.namaRombongan,
        row.nomorPetak,
        row.kodeAncakan,
        row.tanggalMulaiFormatted,
        row.tanggalSelesaiFormatted,
        row.durasiHari,
        row.statusKepatuhan,
        row.namaPengawas,
        row.nipPengawas,
      ]
        .map(escapeSemicolonCsvCell)
        .join(';')
    );

    const headerLine = headers.map(escapeSemicolonCsvCell).join(';');
    const csvContent = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportedFeedback(`${reportRows.length} baris berhasil diekspor ke ${fileName}`);
    window.setTimeout(() => {
      setExportedFeedback(null);
    }, 5000);
  };

  return (
    <section className="rounded-3xl border-2 border-slate-900 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 border-2 border-emerald-800 text-emerald-900 shrink-0">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950">
              Export Laporan ke CSV (Excel)
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-700">
              Filter rentang tanggal dan status terlebih dahulu sebelum mengunduh file siap buka di Microsoft Excel.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={reportRows.length === 0}
          className="min-h-[52px] inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-5 py-3 text-base font-extrabold text-white hover:bg-emerald-800 disabled:bg-slate-400 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="h-5 w-5 shrink-0" />
          <span className="tabular-nums">Unduh CSV ({reportRows.length} Data)</span>
        </button>
      </div>

      {/* Panel Filter Rentang Tanggal & Status */}
      <div className="rounded-2xl border-2 border-slate-300 bg-slate-50 p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
          <div>
            <label
              htmlFor="csv-start-date"
              className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-800"
            >
              <Calendar className="h-3.5 w-3.5 text-emerald-800" />
              <span>Dari Tanggal</span>
            </label>
            <input
              id="csv-start-date"
              type="date"
              value={startDate}
              max={endDate || undefined}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1.5 w-full min-h-[48px] rounded-xl border-2 border-slate-900 bg-white px-3.5 py-2 font-mono-tabular text-sm font-bold text-slate-950 focus:border-emerald-700 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="csv-end-date"
              className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-800"
            >
              <Calendar className="h-3.5 w-3.5 text-emerald-800" />
              <span>Sampai Tanggal</span>
            </label>
            <input
              id="csv-end-date"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1.5 w-full min-h-[48px] rounded-xl border-2 border-slate-900 bg-white px-3.5 py-2 font-mono-tabular text-sm font-bold text-slate-950 focus:border-emerald-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between sm:justify-start lg:justify-end gap-2">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span>Reset Filter</span>
              </button>
            )}
          </div>
        </div>

        <div>
          <p className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
            Filter Status Laporan
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'semua', label: `Semua (${statusCounts.semua})` },
                { key: 'berjalan', label: `Berjalan (${statusCounts.berjalan})` },
                { key: 'terlambat', label: `Terlambat (${statusCounts.terlambat})` },
                { key: 'selesai', label: `Selesai (${statusCounts.selesai})` },
              ] as { key: CsvStatusFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`min-h-[44px] rounded-xl border-2 px-4 py-2 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                  statusFilter === opt.key
                    ? 'border-slate-950 bg-slate-950 text-white'
                    : 'border-slate-400 bg-white text-slate-900 hover:border-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-700">
          <span className="tabular-nums">
            Siap diekspor: <strong className="text-slate-950">{reportRows.length} data</strong>
          </span>
          <span className="font-mono-tabular text-slate-800">
            Nama file: {fileName}
          </span>
        </div>
      </div>

      {exportedFeedback && (
        <div
          role="status"
          className="rounded-xl border-2 border-emerald-800 bg-emerald-50 px-4 py-3 text-sm font-extrabold text-emerald-950"
        >
          {exportedFeedback}
        </div>
      )}

      {/* Tabel Pratinjau Laporan CSV (khusus tampilan Laporan CSV Staff) */}
      {showPreviewTable && (
        <div className="overflow-x-auto rounded-2xl border-2 border-slate-300">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-slate-900 bg-slate-100 text-xs font-extrabold text-slate-800 whitespace-nowrap">
                <th className="py-3 px-3">No</th>
                <th className="py-3 px-3">Nama Vendor</th>
                <th className="py-3 px-3">Nama Rombongan</th>
                <th className="py-3 px-3">Nomor Petak</th>
                <th className="py-3 px-3">Kode Ancakan</th>
                <th className="py-3 px-3">Tanggal Mulai</th>
                <th className="py-3 px-3">Tanggal Selesai</th>
                <th className="py-3 px-3">Durasi Hari</th>
                <th className="py-3 px-3">Status Kepatuhan</th>
                <th className="py-3 px-3">Nama Pengawas</th>
                <th className="py-3 px-3">NIP Pengawas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
              {reportRows.map((row) => (
                <tr key={row.program.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3 font-mono-tabular font-bold text-slate-700">
                    {row.no}
                  </td>
                  <td className="py-3 px-3 font-extrabold text-slate-950 whitespace-nowrap">
                    {row.namaVendor}
                  </td>
                  <td
                    className={`py-3 px-3 font-bold whitespace-nowrap ${
                      !isRegisteredRombongan(row.namaRombongan)
                        ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                        : 'text-slate-900'
                    }`}
                  >
                    {row.namaRombongan}
                  </td>
                  <td
                    className={`py-3 px-3 font-mono-tabular font-bold whitespace-nowrap ${
                      row.nomorPetak !== '-' && !isRegisteredPetak(row.nomorPetak)
                        ? UNREGISTERED_PETAK_TEXT_CLASS
                        : 'text-slate-950'
                    }`}
                  >
                    {row.nomorPetak}
                  </td>
                  <td className="py-3 px-3 font-mono-tabular font-bold text-slate-900 whitespace-nowrap">
                    {row.kodeAncakan}
                  </td>
                  <td className="py-3 px-3 font-mono-tabular font-semibold text-slate-800 whitespace-nowrap">
                    {row.tanggalMulaiFormatted}
                  </td>
                  <td className="py-3 px-3 font-mono-tabular font-semibold text-slate-800 whitespace-nowrap">
                    {row.tanggalSelesaiFormatted}
                  </td>
                  <td className="py-3 px-3 font-mono-tabular font-extrabold text-slate-950 whitespace-nowrap">
                    {row.durasiHari}
                  </td>
                  <td className="py-3 px-3 font-extrabold whitespace-nowrap">
                    <span
                      className={
                        row.statusKepatuhan === 'Selesai Tepat Waktu' ||
                        row.statusKepatuhan === 'Berjalan Normal'
                          ? 'text-emerald-800'
                          : row.statusKepatuhan === 'Peringatan Hari ke-3'
                            ? 'text-yellow-800'
                            : 'text-red-800'
                      }
                    >
                      {row.statusKepatuhan}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-bold text-slate-900 whitespace-nowrap">
                    {row.namaPengawas}
                  </td>
                  <td className="py-3 px-3 font-mono-tabular font-bold text-slate-800 whitespace-nowrap">
                    {row.nipPengawas}
                  </td>
                </tr>
              ))}

              {reportRows.length === 0 && (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-sm font-semibold text-slate-600">
                    Tidak ada data program tebang yang sesuai dengan filter tanggal dan status yang dipilih.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
