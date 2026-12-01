import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  PieChart as PieChartIcon,
  X,
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  calculateDeadlineInfo,
  DeadlineStage,
  formatDateTimeID,
  HarvestProgram,
  isRegisteredPetak,
  UNREGISTERED_PETAK_TEXT_CLASS,
} from '../types/harvest';
import { PetakFilterTab } from './PetakMonitoringView';

interface StatusStatsChartProps {
  programs: HarvestProgram[];
  now: Date;
  onNavigateToMonitoring: (filter: PetakFilterTab, search?: string) => void;
}

interface PetakSummaryItem {
  nomorPetak: string;
  stage: DeadlineStage; // 'normal' | 'peringatan' | 'terlambat' | 'selesai'
  isFinished: boolean;
  finishedOverdue: boolean;
  ancakanList: string[];
  vendorList: string[];
  rombonganCount: number;
  earliestStartIso: string;
  earliestStartMs: number;
  latestEndIso: string;
  latestEndMs: number;
  maxHariKe: number;
  durationDays: number;
  elapsedHours: number;
}

type DonutDetailFilter = 'all' | 'normal' | 'terlambat';

const MS_PER_HOUR = 1000 * 60 * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;
const THREE_DAYS_MS = 72 * MS_PER_HOUR;

const GREEN_NORMAL = '#15803D';
const RED_TERLAMBAT = '#DC2626';

function parseDateSafe(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: () => Date }).toDate === 'function'
  ) {
    const d = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function buildPetakSummaries(items: HarvestProgram[], now: Date): PetakSummaryItem[] {
  const byPetak = new Map<string, HarvestProgram[]>();
  for (const p of items) {
    const key = (p.nomorPetak || '-').trim().toUpperCase() || '-';
    const list = byPetak.get(key) || [];
    list.push(p);
    byPetak.set(key, list);
  }

  const results: PetakSummaryItem[] = [];

  for (const [nomorPetak, petakPrograms] of byPetak.entries()) {
    const ancakanSet = new Set<string>();
    const vendorSet = new Set<string>();
    let allSelesai = true;
    let earliestStartMs = Infinity;
    let earliestStartIso = petakPrograms[0].tanggalMulai;
    let latestEndMs = 0;
    let latestEndIso = petakPrograms[0].tanggalMulai;

    for (const p of petakPrograms) {
      if (p.status !== 'selesai') allSelesai = false;
      ancakanSet.add((p.kodeAncakan || '-').trim().toUpperCase() || '-');
      vendorSet.add((p.vendor || '').trim() || 'Tanpa Vendor');

      const startDt = parseDateSafe(p.tanggalMulai);
      const startMs = startDt ? startDt.getTime() : now.getTime();
      if (startMs < earliestStartMs) {
        earliestStartMs = startMs;
        earliestStartIso = p.tanggalMulai;
      }

      if (p.status === 'berjalan') {
        if (now.getTime() > latestEndMs) {
          latestEndMs = now.getTime();
          latestEndIso = now.toISOString();
        }
      } else {
        const endDt = parseDateSafe(p.completedAt) || parseDateSafe(p.updatedAt);
        const endMs = endDt ? endDt.getTime() : startMs;
        if (endMs > latestEndMs) {
          latestEndMs = endMs;
          latestEndIso = endDt ? endDt.toISOString() : p.tanggalMulai;
        }
      }
    }

    const safeStartMs = Number.isFinite(earliestStartMs) ? earliestStartMs : now.getTime();
    const safeEndMs = Math.max(safeStartMs, latestEndMs || now.getTime());
    const diffMs = Math.max(0, safeEndMs - safeStartMs);
    const durationDays = Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
    const elapsedHours = Math.floor(diffMs / MS_PER_HOUR);
    const isFinished = allSelesai;
    const finishedOverdue = isFinished && diffMs > THREE_DAYS_MS;

    let stage: DeadlineStage = 'selesai';
    let maxHariKe = durationDays;
    if (!isFinished) {
      const petakDeadline = calculateDeadlineInfo(earliestStartIso, 'berjalan', now);
      stage = petakDeadline.stage;
      maxHariKe = petakDeadline.hariKe;
    }

    results.push({
      nomorPetak,
      stage,
      isFinished,
      finishedOverdue,
      ancakanList: Array.from(ancakanSet).sort((a, b) => a.localeCompare(b, 'id')),
      vendorList: Array.from(vendorSet).sort((a, b) => a.localeCompare(b, 'id')),
      rombonganCount: petakPrograms.length,
      earliestStartIso,
      earliestStartMs: safeStartMs,
      latestEndIso,
      latestEndMs: safeEndMs,
      maxHariKe,
      durationDays,
      elapsedHours,
    });
  }

  results.sort((a, b) => a.earliestStartMs - b.earliestStartMs);
  return results;
}

export const StatusStatsChart: React.FC<StatusStatsChartProps> = ({
  programs,
  now,
  onNavigateToMonitoring,
}) => {
  const [detailModalCategory, setDetailModalCategory] = useState<PetakFilterTab | null>(null);
  const [donutDetailFilter, setDonutDetailFilter] = useState<DonutDetailFilter | null>(null);

  const todayFormatted = useMemo(
    () =>
      new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(now),
    [now]
  );

  // Bagian 1 (Kiri): Status Petak Tebang Hari Ini (1 petak utuh dari awal tebang hingga selesai)
  const { activePetaks, completedPetaks, partCounts } = useMemo(() => {
    const allPetakGroups = buildPetakSummaries(programs, now);
    const activeGroups = allPetakGroups.filter((p) => !p.isFinished);
    const completedGroups = allPetakGroups.filter((p) => p.isFinished);

    let normal = 0;
    let peringatan = 0;
    let terlambat = 0;
    for (const petak of activeGroups) {
      if (petak.stage === 'normal') normal++;
      else if (petak.stage === 'peringatan') peringatan++;
      else if (petak.stage === 'terlambat') terlambat++;
    }

    return {
      activePetaks: activeGroups,
      completedPetaks: completedGroups,
      partCounts: {
        normal,
        peringatan,
        terlambat,
        selesai: completedGroups.length,
        total: allPetakGroups.length,
      },
    };
  }, [programs, now]);

  // Bagian 2 (Kanan): Diagram Donat To Date saja (1 petak utuh dari awal tebang hingga selesai)
  const donutStats = useMemo(() => {
    const endOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59,
      999
    ).getTime();

    const todatePrograms = programs.filter((p) => {
      const startDt = parseDateSafe(p.tanggalMulai);
      const startMs = startDt ? startDt.getTime() : now.getTime();
      return startMs <= endOfToday;
    });

    const todatePetaks = buildPetakSummaries(todatePrograms, now);

    const normalPetaks: PetakSummaryItem[] = [];
    const terlambatPetaks: PetakSummaryItem[] = [];
    let peringatanExcluded = 0;

    for (const petak of todatePetaks) {
      if (petak.isFinished) {
        if (petak.finishedOverdue) terlambatPetaks.push(petak);
        else normalPetaks.push(petak);
      } else {
        if (petak.stage === 'normal') normalPetaks.push(petak);
        else if (petak.stage === 'terlambat') terlambatPetaks.push(petak);
        else if (petak.stage === 'peringatan') peringatanExcluded++;
      }
    }

    const normalCount = normalPetaks.length;
    const terlambatCount = terlambatPetaks.length;
    const totalEvaluated = normalCount + terlambatCount;

    let normalPercent = 0;
    let terlambatPercent = 0;
    if (totalEvaluated > 0) {
      normalPercent = Math.round((normalCount / totalEvaluated) * 100);
      if (normalCount > 0 && terlambatCount > 0) {
        normalPercent = Math.min(99, Math.max(1, normalPercent));
      }
      terlambatPercent = 100 - normalPercent;
    }

    return {
      normalCount,
      terlambatCount,
      peringatanExcluded,
      totalEvaluated,
      normalPercent,
      terlambatPercent,
      normalPetaks,
      terlambatPetaks,
    };
  }, [programs, now]);

  const donutData = [
    {
      key: 'normal' as const,
      name: 'Normal (1–2 Hari)',
      value: donutStats.normalCount,
      percent: donutStats.normalPercent,
      color: GREEN_NORMAL,
    },
    {
      key: 'terlambat' as const,
      name: 'Terlambat (> 3 Hari)',
      value: donutStats.terlambatCount,
      percent: donutStats.terlambatPercent,
      color: RED_TERLAMBAT,
    },
  ];

  const nonZeroDonutData = donutData.filter((d) => d.value > 0);

  const modalItems = useMemo(() => {
    if (!detailModalCategory) return [];
    if (detailModalCategory === 'selesai') return completedPetaks;
    return activePetaks.filter((p) => p.stage === detailModalCategory);
  }, [detailModalCategory, activePetaks, completedPetaks]);

  const modalMeta = useMemo(() => {
    if (detailModalCategory === 'normal') {
      return {
        title: 'Detail Petak · Normal (1–2 Hari)',
        headerBg: 'bg-emerald-700 text-white',
        desc: 'Petak yang sedang ditebang dalam rentang waktu normal 1–2 hari.',
      };
    }
    if (detailModalCategory === 'peringatan') {
      return {
        title: 'Detail Petak · Peringatan Hari ke-3',
        headerBg: 'bg-yellow-400 text-slate-950',
        desc: 'Petak yang sudah memasuki hari ke-3 dan perlu segera diselesaikan hari ini.',
      };
    }
    if (detailModalCategory === 'terlambat') {
      return {
        title: 'Detail Petak · Terlambat (> 3 Hari)',
        headerBg: 'bg-red-700 text-white',
        desc: 'Petak yang masih berjalan dan sudah melewati batas waktu 3 hari (72 jam).',
      };
    }
    return {
      title: 'Detail Petak · Selesai Tebang',
      headerBg: 'bg-slate-900 text-white',
      desc: 'Daftar petak yang seluruh program tebangannya telah diselesaikan.',
    };
  }, [detailModalCategory]);

  const donutModalItems = useMemo(() => {
    if (!donutDetailFilter) return [];
    if (donutDetailFilter === 'normal') return donutStats.normalPetaks;
    if (donutDetailFilter === 'terlambat') return donutStats.terlambatPetaks;
    return [...donutStats.terlambatPetaks, ...donutStats.normalPetaks];
  }, [donutDetailFilter, donutStats]);

  const statusSegments: {
    key: Exclude<PetakFilterTab, 'all'>;
    label: string;
    count: number;
    topBarClass: string;
    panelClass: string;
    valueClass: string;
    icon: React.ReactNode;
  }[] = [
    {
      key: 'normal',
      label: 'Normal (1–2 Hari)',
      count: partCounts.normal,
      topBarClass: 'bg-emerald-700',
      panelClass: 'bg-emerald-50/75 hover:bg-emerald-100/90',
      valueClass: 'text-emerald-900',
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />,
    },
    {
      key: 'peringatan',
      label: 'Peringatan Hari ke-3',
      count: partCounts.peringatan,
      topBarClass: 'bg-yellow-400',
      panelClass: 'bg-yellow-50/85 hover:bg-yellow-100/90',
      valueClass: 'text-yellow-950',
      icon: <AlertTriangle className="h-4 w-4 text-yellow-700 shrink-0" />,
    },
    {
      key: 'terlambat',
      label: 'Terlambat (> 3 Hari)',
      count: partCounts.terlambat,
      topBarClass: 'bg-red-700',
      panelClass: 'bg-red-50/75 hover:bg-red-100/90',
      valueClass: 'text-red-800',
      icon: <AlertOctagon className="h-4 w-4 text-red-700 shrink-0" />,
    },
    {
      key: 'selesai',
      label: 'Selesai Tebang',
      count: partCounts.selesai,
      topBarClass: 'bg-slate-800',
      panelClass: 'bg-slate-50/80 hover:bg-slate-100',
      valueClass: 'text-slate-950',
      icon: <Clock className="h-4 w-4 text-slate-800 shrink-0" />,
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* BAGIAN 1 (SEBELAH KIRI): STATUS PETAK TEBANG (1 Kartu Kompak Dibagi 4 Bagian) */}
      <section
        aria-label="Status Petak Tebang"
        className="lg:col-span-6 rounded-2xl border-2 border-slate-900 bg-white overflow-hidden shadow-sm flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 border-b-2 border-slate-900 bg-slate-50 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800">
              Status Hari Ini · {todayFormatted}
            </p>
            <h2 className="text-base font-extrabold text-slate-950 truncate">
              Status Petak Tebang
            </h2>
          </div>
          <span className="rounded-lg border-2 border-slate-900 bg-white px-2.5 py-1 text-xs font-extrabold text-slate-950 font-mono-tabular whitespace-nowrap shrink-0">
            {partCounts.total} Petak
          </span>
        </div>

        <div className="grid grid-cols-2 flex-1">
          {statusSegments.map((seg, idx) => (
            <div
              key={seg.key}
              className={`flex flex-col justify-between transition-colors min-h-[108px] ${
                seg.panelClass
              } ${idx % 2 === 1 ? 'border-l-2 border-slate-900' : ''} ${
                idx >= 2 ? 'border-t-2 border-slate-900' : ''
              }`}
            >
              <div className={`h-1.5 w-full ${seg.topBarClass}`} />
              <button
                type="button"
                onClick={() => onNavigateToMonitoring(seg.key, '')}
                aria-label={`Filter monitoring petak ${seg.label}`}
                className="group text-left p-3 sm:p-3.5 pb-1.5 flex-1 flex flex-col justify-between w-full cursor-pointer"
              >
                <div className="flex items-start justify-between gap-1.5 w-full">
                  <p className="text-xs font-extrabold text-slate-950 leading-snug">
                    {seg.label}
                  </p>
                  {seg.icon}
                </div>

                <div className="mt-2 flex items-baseline justify-between gap-1.5 w-full">
                  <p className={`font-mono-tabular text-2xl sm:text-3xl font-extrabold leading-none ${seg.valueClass}`}>
                    {seg.count}
                    <span className="ml-1 text-xs font-extrabold text-slate-700">Petak</span>
                  </p>
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-slate-800 group-hover:translate-x-0.5 transition-transform">
                    <span>Filter</span>
                    <ArrowRight className="h-3 w-3" />
                  </span>
                </div>
              </button>

              <div className="px-3 sm:px-3.5 pb-2.5 pt-1 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setDetailModalCategory(seg.key)}
                  className="min-h-[28px] rounded-md border border-slate-900 bg-white/90 hover:bg-white px-2 py-0.5 text-[11px] font-extrabold text-slate-900 cursor-pointer"
                >
                  Detail
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* BAGIAN 2 (SEBELAH KANAN): DIAGRAM DONAT STATUS PETAK TEBANG (TO DATE SAJA) */}
      <section
        aria-label="Diagram Donat Statistik Status Petak Tebang"
        className="lg:col-span-6 rounded-2xl border-2 border-slate-900 bg-white overflow-hidden shadow-sm flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 border-b-2 border-slate-900 bg-slate-50 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-emerald-800">
              <PieChartIcon className="h-3.5 w-3.5 shrink-0" />
              <span>To Date (Hingga Saat Ini)</span>
            </div>
            <h2 className="text-base font-extrabold text-slate-950 truncate">
              Statistik Status Petak Tebang
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setDonutDetailFilter('all')}
            disabled={donutStats.totalEvaluated === 0}
            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border-2 border-slate-900 bg-white px-2.5 py-1 text-xs font-extrabold text-slate-950 hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Lihat Detail</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-center">
          {donutStats.totalEvaluated === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="text-xs sm:text-sm font-extrabold text-slate-800">
                Belum ada data Normal (1–2 Hari) atau Terlambat (&gt; 3 Hari) To Date.
              </p>
              {donutStats.peringatanExcluded > 0 && (
                <p className="text-xs font-bold text-amber-800">
                  {donutStats.peringatanExcluded} petak sedang berada di Peringatan Hari ke-3.
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-center">
              {/* Diagram Donat Kompak (Klik untuk Detail) */}
              <div
                role="button"
                tabIndex={0}
                aria-label="Ketuk diagram donat untuk melihat detail petak To Date"
                onClick={() => setDonutDetailFilter('all')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDonutDetailFilter('all');
                  }
                }}
                className="sm:col-span-5 h-[176px] w-full min-w-0 relative cursor-pointer group"
                title="Ketuk diagram donat untuk melihat detail"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={nonZeroDonutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={72}
                      paddingAngle={nonZeroDonutData.length > 1 ? 3 : 0}
                      stroke="#FFFFFF"
                      strokeWidth={2.5}
                      onClick={(entry, _idx, event) => {
                        if (event && typeof event.stopPropagation === 'function') {
                          event.stopPropagation();
                        }
                        if (entry?.key === 'normal' || entry?.key === 'terlambat') {
                          setDonutDetailFilter(entry.key);
                        } else {
                          setDonutDetailFilter('all');
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {nonZeroDonutData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value, name, item) => {
                        const pct = (item?.payload as { percent?: number } | undefined)?.percent ?? 0;
                        return [`${pct}% (${value} petak)`, String(name)];
                      }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '2px solid #0F172A',
                        borderRadius: '10px',
                        fontWeight: 700,
                        fontSize: '12px',
                        color: '#09090B',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-600">
                    Normal
                  </span>
                  <span className="font-mono-tabular text-xl font-extrabold text-emerald-800 leading-tight">
                    {donutStats.normalPercent}%
                  </span>
                  <span className="font-mono-tabular text-[10px] font-bold text-slate-600">
                    {donutStats.totalEvaluated} Petak
                  </span>
                </div>
              </div>

              {/* 2 Parameter Persentase Kompak (Dapat Ditekan untuk Detail) */}
              <div className="sm:col-span-7 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setDonutDetailFilter('normal')}
                  className="w-full text-left rounded-xl border-2 border-emerald-700 bg-emerald-50 hover:bg-emerald-100/90 p-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-3.5 w-3.5 rounded-sm bg-emerald-700 shrink-0"
                      />
                      <span className="text-xs sm:text-sm font-extrabold text-emerald-950 truncate">
                        Normal (1–2 Hari)
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono-tabular text-xl font-extrabold text-emerald-800">
                        {donutStats.normalPercent}%
                      </span>
                      <span className="ml-1.5 font-mono-tabular text-xs font-extrabold text-emerald-900">
                        ({donutStats.normalCount})
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-sm bg-emerald-200 overflow-hidden">
                    <div
                      className="h-full bg-emerald-700 transition-all"
                      style={{ width: `${donutStats.normalPercent}%` }}
                    />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDonutDetailFilter('terlambat')}
                  className="w-full text-left rounded-xl border-2 border-red-700 bg-red-50 hover:bg-red-100/90 p-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-3.5 w-3.5 rounded-sm bg-red-600 shrink-0"
                      />
                      <span className="text-xs sm:text-sm font-extrabold text-red-950 truncate">
                        Terlambat (&gt; 3 Hari)
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono-tabular text-xl font-extrabold text-red-700">
                        {donutStats.terlambatPercent}%
                      </span>
                      <span className="ml-1.5 font-mono-tabular text-xs font-extrabold text-red-900">
                        ({donutStats.terlambatCount})
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-sm bg-red-200 overflow-hidden">
                    <div
                      className="h-full bg-red-600 transition-all"
                      style={{ width: `${donutStats.terlambatPercent}%` }}
                    />
                  </div>
                </button>

                <p className="text-[11px] font-bold text-slate-600 px-0.5">
                  Ketuk diagram donat atau parameter untuk melihat detail petak.
                  {donutStats.peringatanExcluded > 0
                    ? ` (${donutStats.peringatanExcluded} petak Hari ke-3 tidak dihitung)`
                    : ''}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* MODAL DETAIL BAGIAN 1 (4 KATEGORI STATUS PETAK HARI INI) */}
      {detailModalCategory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
          onClick={() => setDetailModalCategory(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-3xl border-2 border-slate-950 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`px-5 py-4 flex items-start justify-between gap-3 ${modalMeta.headerBg}`}>
              <div>
                <h3 className="text-lg font-extrabold">{modalMeta.title}</h3>
                <p className="mt-0.5 text-xs font-bold opacity-90">{modalMeta.desc}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup detail"
                onClick={() => setDetailModalCategory(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-black/15 hover:bg-black/25 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
              {modalItems.length === 0 ? (
                <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-6 text-center text-sm font-bold text-slate-700">
                  Tidak ada petak pada kategori ini saat ini.
                </div>
              ) : (
                modalItems.map((petak) => (
                  <button
                    key={petak.nomorPetak}
                    type="button"
                    onClick={() => {
                      const targetFilter = detailModalCategory;
                      setDetailModalCategory(null);
                      onNavigateToMonitoring(targetFilter, petak.nomorPetak);
                    }}
                    className="w-full text-left rounded-2xl border-2 border-slate-900 bg-white hover:bg-slate-50 p-4 transition-colors cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-base font-extrabold text-slate-950">
                          Petak{' '}
                          <span
                            className={
                              petak.nomorPetak !== '-' && !isRegisteredPetak(petak.nomorPetak)
                                ? UNREGISTERED_PETAK_TEXT_CLASS
                                : undefined
                            }
                          >
                            {petak.nomorPetak}
                          </span>
                        </p>
                        <p className="font-mono-tabular text-xs font-bold text-slate-600">
                          Ancakan: {petak.ancakanList.join(', ')} · {petak.rombonganCount} Rombongan
                        </p>
                      </div>
                      <span
                        className={`rounded-lg px-2.5 py-1 font-mono-tabular text-xs font-extrabold ${
                          petak.isFinished
                            ? petak.finishedOverdue
                              ? 'bg-red-100 text-red-900 border border-red-700'
                              : 'bg-emerald-100 text-emerald-900 border border-emerald-700'
                            : petak.stage === 'terlambat'
                              ? 'bg-red-100 text-red-900 border border-red-700'
                              : petak.stage === 'peringatan'
                                ? 'bg-yellow-100 text-yellow-950 border border-yellow-600'
                                : 'bg-emerald-100 text-emerald-900 border border-emerald-700'
                        }`}
                      >
                        {petak.isFinished
                          ? petak.finishedOverdue
                            ? `Selesai ${petak.durationDays} Hari (> 3 Hr)`
                            : `Selesai ${petak.durationDays} Hari`
                          : `Hari ke-${petak.maxHariKe} (${petak.elapsedHours} jam)`}
                      </span>
                    </div>

                    <div className="mt-2.5 pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-700">
                      <span>Vendor: {petak.vendorList.join(', ')}</span>
                      <span className="font-mono-tabular">
                        Mulai: {formatDateTimeID(petak.earliestStartIso)}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="border-t-2 border-slate-200 bg-slate-50 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDetailModalCategory(null)}
                className="min-h-[44px] rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetFilter = detailModalCategory;
                  setDetailModalCategory(null);
                  onNavigateToMonitoring(targetFilter, '');
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800 cursor-pointer"
              >
                <span>Buka di Monitoring Petak</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DETAIL BAGIAN 2 (KETIKA DIAGRAM DONAT TO DATE DITEKAN) */}
      {donutDetailFilter && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
          onClick={() => setDonutDetailFilter(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-3xl border-2 border-slate-950 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`px-5 py-4 flex items-start justify-between gap-3 ${
                donutDetailFilter === 'normal'
                  ? 'bg-emerald-700 text-white'
                  : donutDetailFilter === 'terlambat'
                    ? 'bg-red-700 text-white'
                    : 'bg-slate-950 text-white'
              }`}
            >
              <div>
                <h3 className="text-lg font-extrabold">
                  Detail Statistik Status Petak Tebang (To Date)
                </h3>
                <p className="mt-0.5 text-xs font-bold opacity-90">
                  {donutDetailFilter === 'normal'
                    ? `Normal (1–2 Hari / Selesai ≤ 3 Hari): ${donutStats.normalCount} Petak (${donutStats.normalPercent}%)`
                    : donutDetailFilter === 'terlambat'
                      ? `Terlambat (> 3 Hari): ${donutStats.terlambatCount} Petak (${donutStats.terlambatPercent}%)`
                      : `Total ${donutStats.totalEvaluated} Petak · ${donutStats.normalPercent}% Normal · ${donutStats.terlambatPercent}% Terlambat`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup detail diagram"
                onClick={() => setDonutDetailFilter(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-black/20 hover:bg-black/30 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Filter Tab di dalam Modal Detail Donat */}
            <div className="border-b-2 border-slate-200 bg-slate-50 px-4 py-2.5 flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: `Semua (${donutStats.totalEvaluated})` },
                  {
                    key: 'normal',
                    label: `Normal 1–2 Hari (${donutStats.normalCount} · ${donutStats.normalPercent}%)`,
                  },
                  {
                    key: 'terlambat',
                    label: `Terlambat >3 Hari (${donutStats.terlambatCount} · ${donutStats.terlambatPercent}%)`,
                  },
                ] as { key: DonutDetailFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setDonutDetailFilter(tab.key)}
                  className={`min-h-[38px] rounded-xl border-2 px-3 py-1 text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                    donutDetailFilter === tab.key
                      ? tab.key === 'normal'
                        ? 'border-emerald-800 bg-emerald-700 text-white'
                        : tab.key === 'terlambat'
                          ? 'border-red-800 bg-red-700 text-white'
                          : 'border-slate-950 bg-slate-950 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:border-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
              {donutModalItems.length === 0 ? (
                <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-6 text-center text-sm font-bold text-slate-700">
                  Tidak ada petak pada kategori ini.
                </div>
              ) : (
                donutModalItems.map((petak) => {
                  const isLate = petak.isFinished
                    ? petak.finishedOverdue
                    : petak.stage === 'terlambat';
                  return (
                    <button
                      key={`${petak.nomorPetak}-${petak.isFinished ? 'done' : 'act'}`}
                      type="button"
                      onClick={() => {
                        const targetTab: PetakFilterTab = petak.isFinished
                          ? 'selesai'
                          : petak.stage === 'terlambat'
                            ? 'terlambat'
                            : 'normal';
                        setDonutDetailFilter(null);
                        onNavigateToMonitoring(targetTab, petak.nomorPetak);
                      }}
                      className={`w-full text-left rounded-2xl border-2 p-4 transition-colors cursor-pointer ${
                        isLate
                          ? 'border-red-700 bg-red-50/50 hover:bg-red-50'
                          : 'border-emerald-700 bg-emerald-50/50 hover:bg-emerald-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-base font-extrabold text-slate-950">
                            Petak{' '}
                            <span
                              className={
                                petak.nomorPetak !== '-' && !isRegisteredPetak(petak.nomorPetak)
                                  ? UNREGISTERED_PETAK_TEXT_CLASS
                                  : undefined
                              }
                            >
                              {petak.nomorPetak}
                            </span>
                          </p>
                          <p className="font-mono-tabular text-xs font-bold text-slate-600">
                            Ancakan: {petak.ancakanList.join(', ')} · {petak.rombonganCount} Rombongan
                          </p>
                        </div>
                        <span
                          className={`rounded-lg px-2.5 py-1 font-mono-tabular text-xs font-extrabold border ${
                            isLate
                              ? 'bg-red-100 text-red-900 border-red-700'
                              : 'bg-emerald-100 text-emerald-900 border-emerald-700'
                          }`}
                        >
                          {petak.isFinished
                            ? petak.finishedOverdue
                              ? `Selesai Terlambat · ${petak.durationDays} Hari (> 3 Hr)`
                              : `Selesai Normal · ${petak.durationDays} Hari`
                            : petak.stage === 'terlambat'
                              ? `Aktif Terlambat · Hari ke-${petak.maxHariKe} (${petak.elapsedHours} jam)`
                              : `Aktif Normal · Hari ke-${petak.maxHariKe} (${petak.elapsedHours} jam)`}
                        </span>
                      </div>

                      <div className="mt-2.5 pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-700">
                        <span>Vendor: {petak.vendorList.join(', ')}</span>
                        <span className="font-mono-tabular">
                          Mulai: {formatDateTimeID(petak.earliestStartIso)}
                          {petak.isFinished ? ` · Selesai: ${formatDateTimeID(petak.latestEndIso)}` : ''}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="border-t-2 border-slate-200 bg-slate-50 px-5 py-3.5 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setDonutDetailFilter(null)}
                className="min-h-[44px] rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
