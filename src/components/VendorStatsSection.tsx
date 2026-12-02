import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CalendarRange,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  calculateRombonganDeadlineInfo,
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
} from '../types/harvest';

type RombonganTimingTone = 'green' | 'yellow' | 'red';
type VendorStatsPeriodMode = 'todate' | 'last_7_days' | 'month';

interface VendorStatsSectionProps {
  programs: HarvestProgram[];
  now: Date;
  onSelectVendor?: (vendorName: string) => void;
}

interface RombonganDurationDetail {
  id: string;
  namaRombongan: string;
  nomorPetak: string;
  kodeAncakan: string;
  status: HarvestProgram['status'];
  durationMs: number;
  durationLabel: string;
  tone: RombonganTimingTone;
  isCompletedUnder36Hours: boolean;
  isRunningUnder36Hours: boolean;
  isOver36Hours: boolean;
}

interface RombonganCompletionSummary {
  namaRombongan: string;
  totalPrograms: number;
  completedUnder36Count: number;
  completedOverOrEq36Count: number;
  runningUnder36Count: number;
  runningOverOrEq36Count: number;
  overOrEq36TotalCount: number;
  under36Percent: number;
  runningUnder36Percent: number;
  overOrEq36Percent: number;
  avgDurationMs: number;
  avgDurationLabel: string;
  items: RombonganDurationDetail[];
}

interface VendorPerformanceAggregate {
  vendor: string;
  firstName: string;
  isUnassigned: boolean;
  barColor: string;
  total: number;
  completedCount: number;
  runningCount: number;
  over36Count: number;
  completedUnder36Count: number;
  completedOverOrEq36Count: number;
  runningUnder36Count: number;
  runningOverOrEq36Count: number;
  under36CompletionPercent: number;
  avgDurationMs: number;
  avgDurationLabel: string;
  rombonganSummaries: RombonganCompletionSummary[];
}

const UNASSIGNED_VENDOR_LABEL = 'Tanpa Vendor (Data Lama)';
const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const THIRTY_HOURS_MS = 30 * MS_PER_HOUR;
const THIRTY_SIX_HOURS_MS = 36 * MS_PER_HOUR;
const THREE_DAYS_MS = 72 * MS_PER_HOUR;

const GREEN_TARGET = '#15803D';
const AMBER_WARNING = '#B45309';
const RED_CRITICAL = '#DC2626';

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

function formatShortDateID(date: Date): string {
  const shortMonth = (MONTH_NAMES_ID[date.getMonth()] || '').slice(0, 3);
  return `${date.getDate()} ${shortMonth} ${date.getFullYear()}`;
}

function parseDateSafe(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: () => Date }).toDate === 'function'
  ) {
    const parsed = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function getVendorLabel(program: HarvestProgram): { label: string; isUnassigned: boolean } {
  const cleaned = (program.vendor || '').trim();
  if (!cleaned) {
    return { label: UNASSIGNED_VENDOR_LABEL, isUnassigned: true };
  }
  return { label: cleaned, isUnassigned: false };
}

function getVendorFirstName(vendorName: string): string {
  const trimmed = vendorName.trim();
  if (!trimmed) return '-';
  return trimmed.split(/\s+/)[0] || trimmed;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatDurationHoursMinutes(durationMs: number): string {
  const safeMs = Math.max(0, durationMs);
  const totalMinutes = Math.floor(safeMs / MS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours} jam ${minutes} mnt`;
}

function getPerformanceBarColor(percent: number): string {
  if (percent >= 80) return GREEN_TARGET;
  if (percent >= 50) return AMBER_WARNING;
  return RED_CRITICAL;
}

function buildRombonganDetail(
  program: HarvestProgram,
  now: Date
): RombonganDurationDetail {
  const startDt = parseDateSafe(program.tanggalMulai);
  const startMs = startDt ? startDt.getTime() : now.getTime();

  let endDt: Date | null = null;
  if (program.status === 'selesai') {
    endDt = parseDateSafe(program.completedAt) || parseDateSafe(program.updatedAt);
  }

  const endMs = program.status === 'selesai' ? (endDt ? endDt.getTime() : startMs) : now.getTime();
  const durationMs = Math.max(0, endMs - startMs);
  const durationDays = Math.max(1, Math.ceil(durationMs / MS_PER_DAY));
  const durationText = formatDurationHoursMinutes(durationMs);
  const isUnder36Hours = durationMs < THIRTY_SIX_HOURS_MS;
  const isOver36Hours = durationMs >= THIRTY_SIX_HOURS_MS;
  const isOver3Days = durationMs > THREE_DAYS_MS;

  let tone: RombonganTimingTone = 'green';
  let durationLabel = '';

  if (program.status === 'selesai') {
    if (isOver36Hours) {
      tone = 'red';
    } else if (durationMs >= THIRTY_HOURS_MS) {
      tone = 'yellow';
    } else {
      tone = 'green';
    }
    durationLabel = `Selesai ${durationText}${
      isOver3Days ? ` (${durationDays} hr)` : durationMs >= MS_PER_DAY ? ` (${durationDays} hr)` : ''
    }`;
  } else {
    const info = calculateRombonganDeadlineInfo(program.tanggalMulai, 'berjalan', now);
    if (info.stage === 'terlambat' || isOver36Hours) {
      tone = 'red';
    } else if (info.stage === 'peringatan') {
      tone = 'yellow';
    } else {
      tone = 'green';
    }
    durationLabel = `Berjalan ${durationText}`;
  }

  return {
    id: program.id,
    namaRombongan: (program.namaRombongan || '').trim() || 'Rombongan Tanpa Nama',
    nomorPetak: (program.nomorPetak || '-').trim().toUpperCase() || '-',
    kodeAncakan: (program.kodeAncakan || '-').trim().toUpperCase() || '-',
    status: program.status,
    durationMs,
    durationLabel,
    tone,
    isCompletedUnder36Hours: program.status === 'selesai' && isUnder36Hours,
    isRunningUnder36Hours: program.status === 'berjalan' && isUnder36Hours,
    isOver36Hours,
  };
}

function buildRombonganSummaries(
  details: RombonganDurationDetail[]
): RombonganCompletionSummary[] {
  const byRombongan = new Map<
    string,
    {
      displayName: string;
      items: RombonganDurationDetail[];
    }
  >();

  for (const item of details) {
    const key = item.namaRombongan.trim().toLowerCase();
    const existing = byRombongan.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      byRombongan.set(key, {
        displayName: item.namaRombongan.trim(),
        items: [item],
      });
    }
  }

  const summaries: RombonganCompletionSummary[] = Array.from(byRombongan.values()).map(
    ({ displayName, items }) => {
      const sortedItems = [...items].sort((a, b) => {
        if (a.isOver36Hours !== b.isOver36Hours) return a.isOver36Hours ? -1 : 1;
        return b.durationMs - a.durationMs;
      });

      const totalPrograms = sortedItems.length;
      const completedUnder36Count = sortedItems.filter((i) => i.isCompletedUnder36Hours).length;
      const completedOverOrEq36Count = sortedItems.filter(
        (i) => i.status === 'selesai' && i.isOver36Hours
      ).length;
      const runningUnder36Count = sortedItems.filter((i) => i.isRunningUnder36Hours).length;
      const runningOverOrEq36Count = sortedItems.filter(
        (i) => i.status === 'berjalan' && i.isOver36Hours
      ).length;
      const overOrEq36TotalCount = completedOverOrEq36Count + runningOverOrEq36Count;

      const under36Percent =
        totalPrograms > 0 ? roundOneDecimal((completedUnder36Count / totalPrograms) * 100) : 0;
      const runningUnder36Percent =
        totalPrograms > 0 ? roundOneDecimal((runningUnder36Count / totalPrograms) * 100) : 0;
      const overOrEq36Percent =
        totalPrograms > 0 ? roundOneDecimal((overOrEq36TotalCount / totalPrograms) * 100) : 0;

      const totalDurationMs = sortedItems.reduce((acc, i) => acc + i.durationMs, 0);
      const avgDurationMs = totalPrograms > 0 ? Math.round(totalDurationMs / totalPrograms) : 0;

      return {
        namaRombongan: displayName,
        totalPrograms,
        completedUnder36Count,
        completedOverOrEq36Count,
        runningUnder36Count,
        runningOverOrEq36Count,
        overOrEq36TotalCount,
        under36Percent,
        runningUnder36Percent,
        overOrEq36Percent,
        avgDurationMs,
        avgDurationLabel: formatDurationHoursMinutes(avgDurationMs),
        items: sortedItems,
      };
    }
  );

  summaries.sort((a, b) => {
    if (b.under36Percent !== a.under36Percent) return b.under36Percent - a.under36Percent;
    if (b.totalPrograms !== a.totalPrograms) return b.totalPrograms - a.totalPrograms;
    return a.namaRombongan.localeCompare(b.namaRombongan, 'id');
  });

  return summaries;
}

function buildVendorPerformanceAggregates(
  items: HarvestProgram[],
  now: Date
): VendorPerformanceAggregate[] {
  if (items.length === 0) return [];

  const grouped = new Map<
    string,
    {
      isUnassigned: boolean;
      rombonganList: RombonganDurationDetail[];
    }
  >();

  for (const item of items) {
    const { label, isUnassigned } = getVendorLabel(item);
    const detail = buildRombonganDetail(item, now);
    const bucket = grouped.get(label) || {
      isUnassigned,
      rombonganList: [],
    };
    bucket.rombonganList.push(detail);
    grouped.set(label, bucket);
  }

  const results: VendorPerformanceAggregate[] = Array.from(grouped.entries()).map(
    ([vendor, bucket]) => {
      const rombonganList = [...bucket.rombonganList].sort((a, b) => {
        if (a.isOver36Hours !== b.isOver36Hours) return a.isOver36Hours ? -1 : 1;
        if (a.status !== b.status) return a.status === 'berjalan' ? -1 : 1;
        return b.durationMs - a.durationMs;
      });

      const total = rombonganList.length;
      const completedCount = rombonganList.filter((r) => r.status === 'selesai').length;
      const runningCount = total - completedCount;
      const completedUnder36Count = rombonganList.filter((r) => r.isCompletedUnder36Hours).length;
      const completedOverOrEq36Count = rombonganList.filter(
        (r) => r.status === 'selesai' && r.isOver36Hours
      ).length;
      const runningUnder36Count = rombonganList.filter((r) => r.isRunningUnder36Hours).length;
      const runningOverOrEq36Count = rombonganList.filter(
        (r) => r.status === 'berjalan' && r.isOver36Hours
      ).length;

      const over36Count = completedOverOrEq36Count + runningOverOrEq36Count;
      const under36CompletionPercent =
        total > 0 ? roundOneDecimal((completedUnder36Count / total) * 100) : 0;

      const totalDurationMs = rombonganList.reduce((acc, r) => acc + r.durationMs, 0);
      const avgDurationMs = total > 0 ? Math.round(totalDurationMs / total) : 0;

      return {
        vendor,
        firstName: getVendorFirstName(vendor),
        isUnassigned: bucket.isUnassigned,
        barColor: getPerformanceBarColor(under36CompletionPercent),
        total,
        completedCount,
        runningCount,
        over36Count,
        completedUnder36Count,
        completedOverOrEq36Count,
        runningUnder36Count,
        runningOverOrEq36Count,
        under36CompletionPercent,
        avgDurationMs,
        avgDurationLabel: formatDurationHoursMinutes(avgDurationMs),
        rombonganSummaries: buildRombonganSummaries(rombonganList),
      };
    }
  );

  // Urutkan berdasarkan persentase penyelesaian < 36 jam tertinggi
  results.sort((a, b) => {
    if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
    if (b.under36CompletionPercent !== a.under36CompletionPercent) {
      return b.under36CompletionPercent - a.under36CompletionPercent;
    }
    if (b.total !== a.total) return b.total - a.total;
    return a.vendor.localeCompare(b.vendor, 'id');
  });

  return results;
}

export const VendorStatsSection: React.FC<VendorStatsSectionProps> = ({
  programs,
  now,
  onSelectVendor,
}) => {
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const [periodMode, setPeriodMode] = useState<VendorStatsPeriodMode>('todate');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [selectedBarVendorModal, setSelectedBarVendorModal] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear - 1]);
    for (const p of programs) {
      const dt = parseDateSafe(p.tanggalMulai);
      if (dt) years.add(dt.getFullYear());
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [programs, currentYear]);

  const last7DaysStart = useMemo(
    () => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0),
    [now]
  );

  const endOfTodayMs = useMemo(
    () => new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime(),
    [now]
  );

  const periodLabel = useMemo(() => {
    if (periodMode === 'last_7_days') {
      return `1 Minggu Terakhir (${formatShortDateID(last7DaysStart)} – ${formatShortDateID(now)})`;
    }
    if (periodMode === 'month') {
      const monthName = MONTH_NAMES_ID[selectedMonth - 1] || '';
      return `Bulan ${monthName} ${selectedYear}`;
    }
    return `To Date (Awal s/d ${formatShortDateID(now)})`;
  }, [periodMode, last7DaysStart, now, selectedMonth, selectedYear]);

  const filteredPrograms = useMemo(() => {
    if (periodMode === 'todate') {
      return programs.filter((p) => {
        const dt = parseDateSafe(p.tanggalMulai);
        if (!dt) return true;
        return dt.getTime() <= endOfTodayMs;
      });
    }

    if (periodMode === 'last_7_days') {
      const startMs = last7DaysStart.getTime();
      return programs.filter((p) => {
        const dt = parseDateSafe(p.tanggalMulai);
        if (!dt) return false;
        const ms = dt.getTime();
        return ms >= startMs && ms <= endOfTodayMs;
      });
    }

    return programs.filter((p) => {
      const dt = parseDateSafe(p.tanggalMulai);
      if (!dt) return false;
      return dt.getFullYear() === selectedYear && dt.getMonth() + 1 === selectedMonth;
    });
  }, [programs, periodMode, endOfTodayMs, last7DaysStart, selectedYear, selectedMonth]);

  // Tutup modal dengan tombol Escape
  useEffect(() => {
    if (!selectedBarVendorModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedBarVendorModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedBarVendorModal]);

  const vendorBarData = useMemo(
    () => buildVendorPerformanceAggregates(filteredPrograms, now),
    [filteredPrograms, now]
  );

  const activeBarVendorDetail = useMemo(() => {
    if (!selectedBarVendorModal) return null;
    return vendorBarData.find((item) => item.vendor === selectedBarVendorModal) || null;
  }, [vendorBarData, selectedBarVendorModal]);

  const handleBarClick = (entry: unknown) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as {
      vendor?: string;
      payload?: { vendor?: string };
    };
    const vendorName = obj.vendor || obj.payload?.vendor;
    if (vendorName) {
      setSelectedBarVendorModal(vendorName);
    }
  };

  return (
    <section
      aria-label="Statistik Vendor"
      className="rounded-2xl border-2 border-slate-900 bg-white p-4 sm:p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-2.5">
          <div className="rounded-xl bg-emerald-800 p-2 text-white shrink-0">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-950">
              Statistik Vendor · Penyelesaian &lt; 36 Jam (Freshness)
            </h2>
            <p className="text-xs sm:text-sm font-semibold text-slate-600 tabular-nums">
              Menampilkan persentase penyelesaian program tebang berdurasi &lt; 36 jam per vendor. Tekan batang grafik untuk ringkasan masing-masing rombongan.
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-extrabold text-slate-800 tabular-nums self-start sm:self-center shrink-0">
          {vendorBarData.length} Vendor · {filteredPrograms.length} Program
        </div>
      </div>

      {/* Pilihan Waktu Program Tebang: To Date, 1 Minggu Terakhir, dan Pilih Bulan */}
      <div className="rounded-xl border-2 border-slate-200 bg-slate-50 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 mr-1">
            <CalendarRange className="h-4 w-4 text-emerald-800 shrink-0" />
            <span>Waktu Program Tebang:</span>
          </span>

          <div
            role="group"
            aria-label="Filter waktu program tebang"
            className="inline-grid grid-cols-3 gap-1 rounded-xl border-2 border-slate-900 bg-white p-0.5"
          >
            {(
              [
                { id: 'todate', label: 'To Date' },
                { id: 'last_7_days', label: '1 Minggu Terakhir' },
                { id: 'month', label: 'Pilih Bulan' },
              ] as const
            ).map((opt) => {
              const active = periodMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriodMode(opt.id)}
                  aria-pressed={active}
                  className={`min-h-[36px] rounded-lg px-2.5 sm:px-3 py-1 text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-950 text-white'
                      : 'text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {periodMode === 'month' && (
            <div className="flex items-center gap-1.5">
              <label htmlFor="vendor-stats-month-select" className="sr-only">
                Pilih Bulan
              </label>
              <select
                id="vendor-stats-month-select"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="min-h-[38px] rounded-lg border-2 border-slate-900 bg-white px-2.5 py-1 text-xs sm:text-sm font-extrabold text-slate-950 focus:border-emerald-700 focus:outline-none cursor-pointer"
              >
                {MONTH_NAMES_ID.map((monthName, idx) => (
                  <option key={monthName} value={idx + 1}>
                    {monthName}
                  </option>
                ))}
              </select>

              <label htmlFor="vendor-stats-year-select" className="sr-only">
                Pilih Tahun
              </label>
              <select
                id="vendor-stats-year-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="min-h-[38px] rounded-lg border-2 border-slate-900 bg-white px-2.5 py-1 text-xs sm:text-sm font-extrabold text-slate-950 font-mono-tabular focus:border-emerald-700 focus:outline-none cursor-pointer"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          )}

          <p className="text-xs font-bold text-slate-700 tabular-nums">
            Periode: <span className="font-extrabold text-slate-950">{periodLabel}</span>
          </p>
        </div>
      </div>

      {/* Konten Utama: Grafik Batang & Kartu Vendor */}
      {vendorBarData.length === 0 ? (
        <div className="rounded-xl border border-slate-300 bg-slate-50 p-6 text-center">
          <p className="text-sm font-bold text-slate-700">
            {programs.length === 0
              ? 'Belum ada data program rombongan vendor yang tercatat.'
              : `Belum ada data program tebang pada periode ${periodLabel}.`}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Grafik Batang Recharts Interaktif */}
          <div className="rounded-2xl border-2 border-slate-200 bg-slate-50/70 p-3 sm:p-4">
            <div className="h-[280px] sm:h-[310px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={vendorBarData}
                  margin={{ top: 22, right: 16, left: -8, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#CBD5E1" vertical={false} />
                  <XAxis
                    dataKey="vendor"
                    tick={{ fill: '#0F172A', fontSize: 12, fontWeight: 800 }}
                    axisLine={{ stroke: '#0F172A', strokeWidth: 2 }}
                    tickLine={false}
                    interval={0}
                    tickFormatter={(val: string) => getVendorFirstName(val)}
                  />
                  <YAxis
                    domain={[0, 100]}
                    unit="%"
                    tick={{ fill: '#0F172A', fontSize: 12, fontWeight: 700 }}
                    axisLine={{ stroke: '#0F172A', strokeWidth: 2 }}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#E2E8F0', opacity: 0.6 }}
                    formatter={(value, _name, props) => {
                      const row = props?.payload as VendorPerformanceAggregate | undefined;
                      if (!row) return [`${value}%`, 'Penyelesaian < 36 Jam'];
                      return [
                        `${row.under36CompletionPercent}% (${row.completedUnder36Count} dari ${row.total} program selesai < 36 jam) · Tekan untuk ringkasan rombongan`,
                        row.vendor,
                      ];
                    }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '2px solid #0F172A',
                      borderRadius: '12px',
                      fontWeight: 700,
                      fontSize: '12px',
                      color: '#09090B',
                    }}
                  />
                  <Bar
                    dataKey="under36CompletionPercent"
                    name="Penyelesaian < 36 Jam (%)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={56}
                    onClick={handleBarClick}
                    className="cursor-pointer"
                  >
                    <LabelList
                      dataKey="under36CompletionPercent"
                      position="top"
                      formatter={(value) => `${value ?? 0}%`}
                      style={{ fill: '#0F172A', fontSize: 11, fontWeight: 800 }}
                    />
                    {vendorBarData.map((entry) => (
                      <Cell
                        key={entry.vendor}
                        fill={entry.barColor}
                        className="cursor-pointer outline-none"
                        onClick={() => setSelectedBarVendorModal(entry.vendor)}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Kartu Ringkas Vendor (Ketuk untuk Ringkasan Rombongan < 36 Jam) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {vendorBarData.map((item) => {
              const badgeClass =
                item.under36CompletionPercent >= 80
                  ? 'border-emerald-700 bg-emerald-100 text-emerald-950'
                  : item.under36CompletionPercent >= 50
                  ? 'border-amber-700 bg-amber-100 text-amber-950'
                  : 'border-red-700 bg-red-100 text-red-950';

              return (
                <button
                  key={`bar-card-${item.vendor}`}
                  type="button"
                  onClick={() => setSelectedBarVendorModal(item.vendor)}
                  className="min-h-[44px] w-full text-left rounded-xl border-2 border-slate-200 bg-white p-3.5 hover:border-slate-900 hover:bg-slate-50 transition-colors cursor-pointer group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-extrabold text-slate-950 truncate">
                      {item.vendor}
                    </span>
                    <span
                      className={`font-mono-tabular text-xs font-extrabold rounded-md border px-2 py-0.5 shrink-0 ${badgeClass}`}
                    >
                      {item.under36CompletionPercent}%
                    </span>
                  </div>

                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-sm bg-slate-200">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, item.under36CompletionPercent))}%`,
                        backgroundColor: item.barColor,
                      }}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-700 tabular-nums">
                    <span>
                      <strong className="font-mono-tabular text-slate-950">
                        {item.completedUnder36Count}/{item.total}
                      </strong>{' '}
                      selesai &lt; 36 jam
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-700 group-hover:text-slate-950 font-extrabold">
                      <span>{item.rombonganSummaries.length} Rombongan</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* MODAL: Pop-up Ringkasan Masing-Masing Rombongan (< 36 Jam) */}
      {activeBarVendorDetail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="vendor-bar-modal-title"
          className="fixed inset-0 z-[70] bg-slate-950/75 p-4 flex items-center justify-center"
          onClick={() => setSelectedBarVendorModal(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border-2 border-slate-900 bg-white overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="flex items-start justify-between gap-3 border-b-2 border-slate-900 bg-slate-50 px-5 py-4">
              <div className="flex items-start gap-3 min-w-0">
                <span
                  aria-hidden="true"
                  className="mt-1 h-5 w-5 rounded-md shrink-0 border border-slate-900/20"
                  style={{ backgroundColor: activeBarVendorDetail.barColor }}
                />
                <div className="min-w-0">
                  <h3
                    id="vendor-bar-modal-title"
                    className="text-base sm:text-lg font-extrabold text-slate-950 break-words"
                  >
                    Ringkasan Rombongan (&lt; 36 Jam) · {activeBarVendorDetail.vendor}
                  </h3>
                  <p className="mt-0.5 text-xs sm:text-sm font-semibold text-slate-600 tabular-nums">
                    {activeBarVendorDetail.under36CompletionPercent}% program selesai &lt; 36 jam ({activeBarVendorDetail.completedUnder36Count} dari {activeBarVendorDetail.total} program) · {periodLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedBarVendorModal(null)}
                aria-label="Tutup ringkasan rombongan vendor"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border-2 border-slate-900 bg-white text-slate-950 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Ringkasan Metrik Vendor */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 border-b border-slate-200 bg-white px-5 py-3.5">
              <div className="rounded-xl border border-emerald-700 bg-emerald-50 px-3 py-2">
                <div className="text-[11px] font-bold text-emerald-900">Capaian &lt; 36 Jam</div>
                <div className="font-mono-tabular text-base font-extrabold text-emerald-950">
                  {activeBarVendorDetail.under36CompletionPercent}%
                </div>
              </div>
              <div className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2">
                <div className="text-[11px] font-bold text-slate-600">Selesai &lt; 36 Jam</div>
                <div className="font-mono-tabular text-base font-extrabold text-slate-950">
                  {activeBarVendorDetail.completedUnder36Count} / {activeBarVendorDetail.total}
                </div>
              </div>
              <div className="rounded-xl border border-red-700 bg-red-50 px-3 py-2">
                <div className="text-[11px] font-bold text-red-900">&ge; 36 Jam</div>
                <div className="font-mono-tabular text-base font-extrabold text-red-950">
                  {activeBarVendorDetail.over36Count} program
                </div>
              </div>
              <div className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2">
                <div className="text-[11px] font-bold text-slate-600">Jumlah Rombongan</div>
                <div className="font-mono-tabular text-base font-extrabold text-slate-950">
                  {activeBarVendorDetail.rombonganSummaries.length} tim
                </div>
              </div>
            </div>

            {/* Ringkasan Masing-Masing Rombongan */}
            <div className="overflow-y-auto px-5 py-4 space-y-3">
              {activeBarVendorDetail.rombonganSummaries.map((romb) => {
                const badgeClass =
                  romb.under36Percent >= 80
                    ? 'border-emerald-700 bg-emerald-100 text-emerald-950'
                    : romb.under36Percent >= 50
                    ? 'border-amber-700 bg-amber-100 text-amber-950'
                    : 'border-red-700 bg-red-100 text-red-950';

                return (
                  <div
                    key={romb.namaRombongan}
                    className="rounded-xl border-2 border-slate-300 bg-slate-50/70 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Users className="h-4 w-4 text-slate-800 shrink-0" />
                          <span
                            className={`text-sm sm:text-base font-extrabold break-words ${
                              romb.namaRombongan !== 'Rombongan Tanpa Nama' &&
                              !isRegisteredRombongan(romb.namaRombongan)
                                ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                                : 'text-slate-950'
                            }`}
                          >
                            {romb.namaRombongan}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-bold text-slate-600 tabular-nums">
                          Total {romb.totalPrograms} program tebang · Rata-rata durasi{' '}
                          <strong className="text-slate-950">{romb.avgDurationLabel}</strong>
                        </p>
                      </div>

                      <span
                        className={`font-mono-tabular text-xs sm:text-sm font-extrabold rounded-md border px-2.5 py-1 shrink-0 ${badgeClass}`}
                      >
                        {romb.under36Percent}% (&lt; 36 Jam)
                      </span>
                    </div>

                    {/* Bar Proporsi Selesai < 36 Jam vs Berjalan < 36 Jam vs >= 36 Jam */}
                    <div className="flex h-3 w-full overflow-hidden rounded-sm bg-slate-200">
                      {romb.under36Percent > 0 && (
                        <div
                          className="h-full"
                          style={{
                            width: `${romb.under36Percent}%`,
                            backgroundColor: GREEN_TARGET,
                          }}
                          title={`Selesai < 36 jam: ${romb.completedUnder36Count} (${romb.under36Percent}%)`}
                        />
                      )}
                      {romb.runningUnder36Percent > 0 && (
                        <div
                          className="h-full"
                          style={{
                            width: `${romb.runningUnder36Percent}%`,
                            backgroundColor: AMBER_WARNING,
                          }}
                          title={`Masih berjalan < 36 jam: ${romb.runningUnder36Count} (${romb.runningUnder36Percent}%)`}
                        />
                      )}
                      {romb.overOrEq36Percent > 0 && (
                        <div
                          className="h-full"
                          style={{
                            width: `${romb.overOrEq36Percent}%`,
                            backgroundColor: RED_CRITICAL,
                          }}
                          title={`>= 36 jam: ${romb.overOrEq36TotalCount} (${romb.overOrEq36Percent}%)`}
                        />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-extrabold tabular-nums">
                      <span className="text-emerald-800">
                        Selesai &lt; 36 jam: {romb.completedUnder36Count}/{romb.totalPrograms} program
                      </span>
                      {romb.runningUnder36Count > 0 && (
                        <span className="text-amber-800">
                          Berjalan &lt; 36 jam: {romb.runningUnder36Count}
                        </span>
                      )}
                      {romb.overOrEq36TotalCount > 0 && (
                        <span className="text-red-700">
                          &ge; 36 jam: {romb.overOrEq36TotalCount}
                        </span>
                      )}
                    </div>

                    {/* Daftar singkat petak & durasi program rombongan */}
                    <div className="border-t border-slate-200 pt-2 flex flex-wrap gap-1.5">
                      {romb.items.map((item) => {
                        const chipTone =
                          item.tone === 'red'
                            ? 'border-red-300 bg-red-50 text-red-950'
                            : item.tone === 'yellow'
                            ? 'border-yellow-400 bg-yellow-50 text-yellow-950'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-950';

                        return (
                          <span
                            key={item.id}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-tabular text-[11px] font-bold ${chipTone}`}
                          >
                            <span>
                              <span
                                className={
                                  item.nomorPetak !== '-' && !isRegisteredPetak(item.nomorPetak)
                                    ? UNREGISTERED_PETAK_TEXT_CLASS
                                    : undefined
                                }
                              >
                                {item.nomorPetak}
                              </span>
                              /{item.kodeAncakan}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.durationLabel}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Modal */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              {onSelectVendor && !activeBarVendorDetail.isUnassigned && (
                <button
                  type="button"
                  onClick={() => {
                    const vendorName = activeBarVendorDetail.vendor;
                    setSelectedBarVendorModal(null);
                    onSelectVendor(vendorName);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border-2 border-emerald-800 bg-emerald-800 px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-emerald-900 cursor-pointer"
                >
                  <span>Buka di Monitoring Petak</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedBarVendorModal(null)}
                className="min-h-[44px] rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
