import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  CloudOff,
  ExternalLink,
  MapPin,
  Navigation,
  Pencil,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { DIVISI3_MAP_PLOTS_BY_NO_BLOK } from '../data/divisi3MapPlots';
import {
  calculateDeadlineInfo,
  calculateRombonganDeadlineInfo,
  DAY3_WARNING_TEXT,
  DeadlineStage,
  formatDateTimeID,
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
  UserRole,
} from '../types/harvest';
import { normalizeNoBlok } from '../utils/utmConverter';

export type PetakFilterTab = 'all' | 'normal' | 'peringatan' | 'terlambat' | 'selesai';

export interface FocusedPetakRequest {
  nomorPetak: string;
  vendorName?: string;
  nonce: number;
}

interface PetakMonitoringViewProps {
  programs: HarvestProgram[];
  filterTab: PetakFilterTab;
  onFilterTabChange: (tab: PetakFilterTab) => void;
  searchQuery: string;
  effectiveRole: UserRole;
  currentUserId: string;
  now: Date;
  onComplete: (program: HarvestProgram) => Promise<void>;
  onEdit?: (program: HarvestProgram) => void;
  onDelete?: (program: HarvestProgram) => void;
  canInput: boolean;
  onOpenInput?: () => void;
  focusedPetakRequest?: FocusedPetakRequest | null;
  onFocusedPetakHandled?: () => void;
  onOpenPetakMap?: (nomorPetak: string) => void;
}

interface RombonganEntry {
  program: HarvestProgram;
  stage: DeadlineStage;
  elapsedHours: number;
  durationLabel: string;
  warningMessage: string | null;
  startMs: number;
}

interface VendorInPetakGroup {
  vendorName: string;
  earliestStartIso: string;
  earliestStartMs: number;
  worstStage: DeadlineStage;
  maxElapsedHours: number;
  rombonganList: RombonganEntry[];
}

interface PetakGroup {
  nomorPetak: string;
  earliestStartIso: string;
  earliestStartMs: number;
  worstStage: DeadlineStage;
  maxHariKe: number;
  totalPrograms: number;
  hasPendingWrites: boolean;
  vendors: VendorInPetakGroup[];
}

function getStagePriority(stage: DeadlineStage): number {
  if (stage === 'terlambat') return 3;
  if (stage === 'peringatan') return 2;
  if (stage === 'normal') return 1;
  return 0;
}

function parseStartMs(tanggalMulai: string, fallback: Date): number {
  const ms = new Date(tanggalMulai).getTime();
  return Number.isNaN(ms) ? fallback.getTime() : ms;
}

function getStageStyles(stage: DeadlineStage, scope: 'petak' | 'rombongan' = 'petak') {
  if (stage === 'normal') {
    return {
      card: 'border-2 border-emerald-700 bg-emerald-50 hover:bg-emerald-100/70',
      detailHeader: 'bg-emerald-700 text-white',
      strip: 'bg-emerald-700 text-white',
      vendorBox: 'border-2 border-emerald-700 bg-emerald-50/70',
      vendorHeader: 'bg-emerald-700 text-white',
      rombonganBox: 'border-2 border-emerald-600 bg-white',
      badgeText: 'text-emerald-900',
      label: scope === 'rombongan' ? 'Hijau (< 30 Jam)' : 'Normal (Hari 1–2)',
    };
  }
  if (stage === 'peringatan') {
    return {
      card: 'border-2 border-yellow-600 bg-yellow-50 hover:bg-yellow-100/80',
      detailHeader: 'bg-yellow-400 text-slate-950',
      strip: 'bg-yellow-400 text-slate-950',
      vendorBox: 'border-2 border-yellow-600 bg-yellow-50',
      vendorHeader: 'bg-yellow-400 text-slate-950',
      rombonganBox: 'border-2 border-yellow-600 bg-yellow-100/70',
      badgeText: 'text-yellow-950',
      label: scope === 'rombongan' ? 'Peringatan (30–36 Jam)' : 'Peringatan Hari ke-3',
    };
  }
  if (stage === 'terlambat') {
    return {
      card: 'border-2 border-red-700 bg-red-50 hover:bg-red-100/70',
      detailHeader: 'bg-red-700 text-white',
      strip: 'bg-red-700 text-white',
      vendorBox: 'border-2 border-red-700 bg-red-50/70',
      vendorHeader: 'bg-red-700 text-white',
      rombonganBox: 'border-2 border-red-700 bg-red-100/60',
      badgeText: 'text-red-900',
      label: scope === 'rombongan' ? 'Terlambat (> 36 Jam)' : 'Terlambat (> 3 Hari)',
    };
  }
  return {
    card: 'border-2 border-slate-400 bg-white hover:bg-slate-50',
    detailHeader: 'bg-slate-900 text-white',
    strip: 'bg-slate-800 text-white',
    vendorBox: 'border-2 border-slate-300 bg-slate-50',
    vendorHeader: 'bg-slate-800 text-white',
    rombonganBox: 'border border-slate-300 bg-white',
    badgeText: 'text-slate-800',
    label: 'Selesai',
  };
}

function StageIcon({ stage }: { stage: DeadlineStage }) {
  if (stage === 'peringatan') return <AlertTriangle className="h-4 w-4 shrink-0" />;
  if (stage === 'terlambat') return <AlertOctagon className="h-4 w-4 shrink-0" />;
  return <CheckCircle2 className="h-4 w-4 shrink-0" />;
}

function parseCompletedMs(program: HarvestProgram): number | null {
  if (program.completedAt) {
    const ms = new Date(program.completedAt).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  const upd = program.updatedAt;
  if (typeof upd === 'string' || typeof upd === 'number') {
    const ms = new Date(upd).getTime();
    if (!Number.isNaN(ms)) return ms;
  } else if (upd instanceof Date) {
    const ms = upd.getTime();
    if (!Number.isNaN(ms)) return ms;
  } else if (
    typeof upd === 'object' &&
    upd !== null &&
    'toDate' in upd &&
    typeof (upd as { toDate?: () => Date }).toDate === 'function'
  ) {
    const ms = (upd as { toDate: () => Date }).toDate().getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return null;
}

function buildPetakGroups(items: HarvestProgram[], now: Date): PetakGroup[] {
  const petakMap = new Map<string, HarvestProgram[]>();

  for (const p of items) {
    const key = (p.nomorPetak || '-').trim().toUpperCase() || '-';
    const list = petakMap.get(key) || [];
    list.push(p);
    petakMap.set(key, list);
  }

  const groups: PetakGroup[] = [];

  for (const [nomorPetak, petakPrograms] of petakMap.entries()) {
    const vendorMap = new Map<string, RombonganEntry[]>();
    let petakEarliestMs = Infinity;
    let petakEarliestIso = petakPrograms[0].tanggalMulai;
    let petakLatestEndMs = 0;
    let allSelesai = true;
    let hasPendingWrites = false;

    for (const p of petakPrograms) {
      if (p.hasPendingWrites) hasPendingWrites = true;
      if (p.status !== 'selesai') allSelesai = false;

      const startMs = parseStartMs(p.tanggalMulai, now);
      if (startMs < petakEarliestMs) {
        petakEarliestMs = startMs;
        petakEarliestIso = p.tanggalMulai;
      }

      if (p.status === 'selesai') {
        const endMs = parseCompletedMs(p) ?? startMs;
        if (endMs > petakLatestEndMs) petakLatestEndMs = endMs;
      } else {
        if (now.getTime() > petakLatestEndMs) petakLatestEndMs = now.getTime();
      }

      // Peringatan Rombongan menggunakan batas < 36 jam (<30h hijau, 30-36h kuning, >36h merah)
      const rombonganDeadline = calculateRombonganDeadlineInfo(
        p.tanggalMulai,
        p.status,
        now,
        p.completedAt
      );

      const vendorKey = (p.vendor || '').trim() || 'Tanpa Vendor';
      const vList = vendorMap.get(vendorKey) || [];
      vList.push({
        program: p,
        stage: rombonganDeadline.stage,
        elapsedHours: rombonganDeadline.elapsedHours,
        durationLabel: rombonganDeadline.durationLabel,
        warningMessage: rombonganDeadline.warningMessage,
        startMs,
      });
      vendorMap.set(vendorKey, vList);
    }

    // Status Petak dihitung sebagai 1 petak utuh dari awal tebang hingga seluruh program di petak selesai
    let petakWorstStage: DeadlineStage = 'selesai';
    let petakMaxHariKe = 1;
    if (allSelesai) {
      const safeEndMs = Math.max(petakEarliestMs, petakLatestEndMs || petakEarliestMs);
      const diffMs = Math.max(0, safeEndMs - petakEarliestMs);
      petakWorstStage = 'selesai';
      petakMaxHariKe = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    } else {
      const petakDeadline = calculateDeadlineInfo(petakEarliestIso, 'berjalan', now);
      petakWorstStage = petakDeadline.stage;
      petakMaxHariKe = petakDeadline.hariKe;
    }

    const vendors: VendorInPetakGroup[] = Array.from(vendorMap.entries()).map(
      ([vendorName, rombonganList]) => {
        rombonganList.sort((a, b) => a.startMs - b.startMs);
        let earliestMs = Infinity;
        let earliestIso = rombonganList[0].program.tanggalMulai;
        let worstStage: DeadlineStage = 'selesai';
        let maxHours = 0;

        for (const r of rombonganList) {
          if (r.startMs < earliestMs) {
            earliestMs = r.startMs;
            earliestIso = r.program.tanggalMulai;
          }
          if (getStagePriority(r.stage) > getStagePriority(worstStage)) {
            worstStage = r.stage;
          }
          if (r.elapsedHours > maxHours) {
            maxHours = r.elapsedHours;
          }
        }

        return {
          vendorName,
          earliestStartIso: earliestIso,
          earliestStartMs: earliestMs,
          worstStage,
          maxElapsedHours: maxHours,
          rombonganList,
        };
      }
    );

    // Urutkan vendor di dalam petak berdasarkan waktu mulai paling awal
    vendors.sort((a, b) => {
      if (a.earliestStartMs !== b.earliestStartMs) {
        return a.earliestStartMs - b.earliestStartMs;
      }
      return a.vendorName.localeCompare(b.vendorName, 'id');
    });

    groups.push({
      nomorPetak,
      earliestStartIso: petakEarliestIso,
      earliestStartMs: petakEarliestMs,
      worstStage: petakWorstStage,
      maxHariKe: petakMaxHariKe,
      totalPrograms: petakPrograms.length,
      hasPendingWrites,
      vendors,
    });
  }

  // Urutkan petak berdasarkan waktu awal dimulainya tebangan (paling awal di atas)
  groups.sort((a, b) => {
    if (a.earliestStartMs !== b.earliestStartMs) {
      return a.earliestStartMs - b.earliestStartMs;
    }
    return a.nomorPetak.localeCompare(b.nomorPetak, 'id');
  });

  return groups;
}

export const PetakMonitoringView: React.FC<PetakMonitoringViewProps> = ({
  programs,
  filterTab,
  onFilterTabChange,
  searchQuery,
  effectiveRole,
  currentUserId,
  now,
  onComplete,
  onEdit,
  onDelete,
  canInput,
  onOpenInput,
  focusedPetakRequest,
  onFocusedPetakHandled,
  onOpenPetakMap,
}) => {
  const [selectedPetakKey, setSelectedPetakKey] = useState<string | null>(null);
  const [expandedVendors, setExpandedVendors] = useState<Record<string, boolean>>({});
  const [confirmCompleteId, setConfirmCompleteId] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const toggleVendorExpanded = (vendorName: string) => {
    setExpandedVendors((prev) => ({
      ...prev,
      [vendorName]: !prev[vendorName],
    }));
  };

  const closePetakModal = () => {
    setSelectedPetakKey(null);
    setExpandedVendors({});
    setConfirmCompleteId(null);
  };

  const allPetaks = useMemo(() => buildPetakGroups(programs, now), [programs, now]);

  useEffect(() => {
    if (!focusedPetakRequest || allPetaks.length === 0) return;
    const targetKey = focusedPetakRequest.nomorPetak.trim().toUpperCase();
    const matched = allPetaks.find((p) => p.nomorPetak === targetKey);
    if (!matched) return;

    if (matched.worstStage === 'selesai' && filterTab !== 'selesai') {
      onFilterTabChange('selesai');
    } else if (matched.worstStage !== 'selesai' && filterTab === 'selesai') {
      onFilterTabChange('all');
    }

    setSelectedPetakKey(matched.nomorPetak);
    setConfirmCompleteId(null);
    if (focusedPetakRequest.vendorName) {
      setExpandedVendors({ [focusedPetakRequest.vendorName]: true });
    } else {
      setExpandedVendors({});
    }
    if (onFocusedPetakHandled) {
      onFocusedPetakHandled();
    }
  }, [focusedPetakRequest, allPetaks, filterTab, onFilterTabChange, onFocusedPetakHandled]);

  const activePetaks = useMemo(
    () => allPetaks.filter((p) => p.worstStage !== 'selesai'),
    [allPetaks]
  );
  const completedPetaks = useMemo(
    () => allPetaks.filter((p) => p.worstStage === 'selesai'),
    [allPetaks]
  );

  const petakCounts = useMemo(() => {
    let normal = 0;
    let peringatan = 0;
    let terlambat = 0;
    for (const petak of activePetaks) {
      if (petak.worstStage === 'normal') normal++;
      else if (petak.worstStage === 'peringatan') peringatan++;
      else if (petak.worstStage === 'terlambat') terlambat++;
    }
    return {
      all: activePetaks.length,
      normal,
      peringatan,
      terlambat,
      selesai: completedPetaks.length,
    };
  }, [activePetaks, completedPetaks.length]);

  const visiblePetaks = useMemo(() => {
    const source = filterTab === 'selesai' ? completedPetaks : activePetaks;
    const q = searchQuery.trim().toLowerCase();

    return source.filter((petak) => {
      if (filterTab !== 'all' && filterTab !== 'selesai' && petak.worstStage !== filterTab) {
        return false;
      }
      if (!q) return true;
      if (petak.nomorPetak.toLowerCase().includes(q)) return true;
      return petak.vendors.some(
        (v) =>
          v.vendorName.toLowerCase().includes(q) ||
          v.rombonganList.some(
            (r) =>
              r.program.namaRombongan.toLowerCase().includes(q) ||
              r.program.kodeAncakan.toLowerCase().includes(q) ||
              r.program.createdByName.toLowerCase().includes(q)
          )
      );
    });
  }, [filterTab, activePetaks, completedPetaks, searchQuery]);

  const selectedPetak = useMemo(() => {
    if (!selectedPetakKey) return null;
    return allPetaks.find((p) => p.nomorPetak === selectedPetakKey) || null;
  }, [selectedPetakKey, allPetaks]);

  const handleConfirmComplete = async (program: HarvestProgram) => {
    setSubmittingId(program.id);
    try {
      await onComplete(program);
      setConfirmCompleteId(null);
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Legenda Ringkas Aturan Warna + Filter Petak */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {(
            [
              {
                key: 'all',
                label: `Sedang Ditebang (${petakCounts.all})`,
                activeClass: 'border-slate-950 bg-slate-950 text-white',
                inactiveClass: 'border-slate-300 bg-white text-slate-800 hover:border-slate-900',
              },
              {
                key: 'normal',
                label: `Hari 1–2 (${petakCounts.normal})`,
                activeClass: 'border-emerald-700 bg-emerald-700 text-white',
                inactiveClass: 'border-emerald-600 bg-white text-slate-900 hover:bg-emerald-50',
              },
              {
                key: 'peringatan',
                label: `Hari ke-3 (${petakCounts.peringatan})`,
                activeClass: 'border-yellow-600 bg-yellow-400 text-slate-950',
                inactiveClass: 'border-yellow-500 bg-white text-slate-900 hover:bg-yellow-50',
              },
              {
                key: 'terlambat',
                label: `> 3 Hari (${petakCounts.terlambat})`,
                activeClass: 'border-red-700 bg-red-700 text-white',
                inactiveClass: 'border-red-600 bg-white text-slate-900 hover:bg-red-50',
              },
              {
                key: 'selesai',
                label: `Selesai (${petakCounts.selesai})`,
                activeClass: 'border-slate-950 bg-slate-950 text-white',
                inactiveClass: 'border-slate-300 bg-white text-slate-800 hover:border-slate-900',
              },
            ] as {
              key: PetakFilterTab;
              label: string;
              activeClass: string;
              inactiveClass: string;
            }[]
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => onFilterTabChange(tab.key)}
              className={`min-h-[44px] rounded-xl border-2 px-3.5 py-2 text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                filterTab === tab.key ? tab.activeClass : tab.inactiveClass
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="text-xs font-bold text-slate-700 whitespace-nowrap">
          Urutan: Waktu mulai tebang paling awal · Tekan petak untuk lihat vendor
        </p>
      </div>

      {/* Grid Daftar Petak yang Sedang Ditebang */}
      {visiblePetaks.length === 0 ? (
        <div className="rounded-2xl border-2 border-slate-300 bg-white p-8 sm:p-10 text-center">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-950">
            {programs.length === 0
              ? 'Belum Ada Petak yang Sedang Ditebang'
              : filterTab === 'selesai'
                ? 'Belum Ada Petak yang Selesai Tebang'
                : 'Tidak Ada Petak yang Sesuai Filter'}
          </h2>
          <p className="mt-1.5 text-sm font-medium text-slate-700 max-w-md mx-auto">
            {programs.length === 0
              ? canInput
                ? 'Catat program tebang pertama untuk memantau petak dan vendor secara real-time.'
                : 'Petak yang sedang ditebang akan tampil di sini secara otomatis.'
              : 'Ubah filter status atau kata kunci pencarian untuk melihat petak lainnya.'}
          </p>
          {programs.length === 0 && canInput && onOpenInput && (
            <button
              type="button"
              onClick={onOpenInput}
              className="mt-5 min-h-[48px] inline-flex items-center justify-center rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Input Program Tebang
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visiblePetaks.map((petak) => {
            const styles = getStageStyles(petak.worstStage);
            const mapPlot = DIVISI3_MAP_PLOTS_BY_NO_BLOK.get(normalizeNoBlok(petak.nomorPetak));
            return (
              <button
                key={petak.nomorPetak}
                type="button"
                onClick={() => {
                  setConfirmCompleteId(null);
                  setExpandedVendors({});
                  setSelectedPetakKey(petak.nomorPetak);
                }}
                className={`text-left rounded-2xl overflow-hidden flex flex-col justify-between transition-colors cursor-pointer ${styles.card}`}
              >
                {/* Strip Status Warna Petak */}
                <div className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 ${styles.strip}`}>
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide truncate">
                    <StageIcon stage={petak.worstStage} />
                    <span>{styles.label}</span>
                  </span>
                  <span className="font-mono-tabular text-xs font-extrabold whitespace-nowrap shrink-0">
                    Hari ke-{petak.maxHariKe}
                  </span>
                </div>

                {/* Isi Ringkas Petak */}
                <div className="p-4 sm:p-5 w-full space-y-3">
                  {petak.worstStage === 'peringatan' && (
                    <div className="rounded-xl border border-yellow-700 bg-yellow-200 px-3 py-2 text-xs font-extrabold text-slate-950 leading-snug">
                      {DAY3_WARNING_TEXT}
                    </div>
                  )}

                  {petak.hasPendingWrites && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
                      <CloudOff className="h-3.5 w-3.5 shrink-0" />
                      <span>Menunggu Sinyal</span>
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-slate-700 tabular-nums">
                        Nomor Petak
                        {mapPlot
                          ? ` · ${mapPlot.luas.toFixed(2)} ha · KTG ${mapPlot.ktg || '-'}${
                              mapPlot.varietas ? ` · ${mapPlot.varietas}` : ''
                            }`
                          : ''}
                      </p>
                      <h3
                        className={`font-mono-tabular text-2xl sm:text-3xl font-extrabold tracking-tight ${
                          petak.nomorPetak !== '-' && !isRegisteredPetak(petak.nomorPetak)
                            ? UNREGISTERED_PETAK_TEXT_CLASS
                            : 'text-slate-950'
                        }`}
                      >
                        {petak.nomorPetak}
                      </h3>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-900 mt-1 shrink-0">
                      <span>Lihat Vendor</span>
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </div>

                  <div className="space-y-1 text-xs sm:text-sm font-bold text-slate-800 border-t border-slate-900/10 pt-3">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-slate-700 shrink-0" />
                      <span className="font-mono-tabular">
                        Mulai Awal: {formatDateTimeID(petak.earliestStartIso)}
                      </span>
                    </div>
                    <p className="tabular-nums text-slate-700">
                      {petak.vendors.length} Vendor · {petak.totalPrograms} Rombongan
                    </p>
                    <p className="text-xs font-semibold text-slate-700 truncate">
                      {petak.vendors.map((v) => v.vendorName).join(' · ')}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Modal / Drawer Detail Petak -> List Nama Vendor -> Tombol Lihat Rombongan */}
      {selectedPetak && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/75 p-3 sm:p-6 flex items-start sm:items-center justify-center"
          onClick={closePetakModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-petak-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl my-4 rounded-2xl border-2 border-slate-900 bg-white overflow-hidden shadow-2xl"
          >
            {/* Header Detail Petak */}
            {(() => {
              const headerStyle = getStageStyles(selectedPetak.worstStage).detailHeader;
              return (
                <div className={`px-5 py-4 flex items-start justify-between gap-4 ${headerStyle}`}>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold uppercase tracking-wide opacity-90">
                      Detail Petak {filterTab === 'selesai' ? 'Selesai' : 'Sedang Ditebang'} · Hari ke-{selectedPetak.maxHariKe}
                    </p>
                    <h2
                      id="detail-petak-title"
                      className="mt-0.5 font-mono-tabular text-2xl sm:text-3xl font-extrabold"
                    >
                      Petak{' '}
                      <span
                        className={
                          selectedPetak.nomorPetak !== '-' &&
                          !isRegisteredPetak(selectedPetak.nomorPetak)
                            ? selectedPetak.worstStage === 'peringatan'
                              ? 'text-sky-700 underline decoration-sky-600 decoration-2 underline-offset-4'
                              : 'text-sky-200 underline decoration-sky-300 decoration-2 underline-offset-4'
                            : undefined
                        }
                      >
                        {selectedPetak.nomorPetak}
                      </span>
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm font-bold opacity-95 tabular-nums">
                      Mulai Awal: {formatDateTimeID(selectedPetak.earliestStartIso)} ·{' '}
                      {selectedPetak.vendors.length} Vendor · {selectedPetak.totalPrograms} Rombongan
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={closePetakModal}
                    aria-label="Tutup detail petak"
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-white/95 text-slate-950 hover:bg-white cursor-pointer shrink-0"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              );
            })()}

            {/* Daftar Nama Vendor dengan Pilihan Lihat Rombongan */}
            <div className="p-4 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto bg-slate-50">
              {(() => {
                const selectedMapPlot = DIVISI3_MAP_PLOTS_BY_NO_BLOK.get(
                  normalizeNoBlok(selectedPetak.nomorPetak)
                );
                if (!selectedMapPlot) return null;
                return (
                  <div className="rounded-xl border-2 border-slate-900 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 text-xs sm:text-sm font-bold text-slate-800">
                      <p className="tabular-nums">
                        Luas Petak: <span className="font-extrabold text-slate-950">{selectedMapPlot.luas.toFixed(2)} ha</span> · KTG: <span className="font-extrabold text-slate-950">{selectedMapPlot.ktg || '-'}</span> · Varietas: <span className="font-extrabold text-slate-950">{selectedMapPlot.varietas || '-'}</span> · Kawasan {selectedMapPlot.kawasan}
                      </p>
                      <p className="font-mono-tabular text-xs text-slate-600">
                        Koordinat: {selectedMapPlot.lat}, {selectedMapPlot.lng}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onOpenPetakMap && (
                        <button
                          type="button"
                          onClick={() => {
                            const petakKey = selectedPetak.nomorPetak;
                            closePetakModal();
                            onOpenPetakMap(petakKey);
                          }}
                          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                        >
                          <MapPin className="h-4 w-4 shrink-0" />
                          <span>Tracking Tebang</span>
                        </button>
                      )}
                      <a
                        href={selectedMapPlot.googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-800 whitespace-nowrap"
                      >
                        <Navigation className="h-4 w-4 shrink-0" />
                        <span>Google Maps</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    </div>
                  </div>
                );
              })()}

              {selectedPetak.worstStage === 'peringatan' && (
                <div className="rounded-xl border-2 border-yellow-600 bg-yellow-100 p-3.5 text-sm font-extrabold text-slate-950">
                  {DAY3_WARNING_TEXT}
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-800">
                  Daftar Vendor di Petak{' '}
                  <span
                    className={
                      selectedPetak.nomorPetak !== '-' &&
                      !isRegisteredPetak(selectedPetak.nomorPetak)
                        ? UNREGISTERED_PETAK_TEXT_CLASS
                        : undefined
                    }
                  >
                    {selectedPetak.nomorPetak}
                  </span>{' '}
                  ({selectedPetak.vendors.length})
                </h3>
                <span className="text-xs font-bold text-slate-600">
                  Tekan Lihat Rombongan untuk rincian
                </span>
              </div>

              {selectedPetak.vendors.map((vendorGroup) => {
                const vStyles = getStageStyles(vendorGroup.worstStage, 'rombongan');
                const isExpanded = Boolean(expandedVendors[vendorGroup.vendorName]);
                return (
                  <section
                    key={vendorGroup.vendorName}
                    className={`rounded-2xl overflow-hidden ${vStyles.vendorBox}`}
                  >
                    {/* Baris Nama Vendor + Status Durasi + Tombol Lihat Rombongan */}
                    <div
                      className={`px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${vStyles.vendorHeader}`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <Users className="h-4 w-4 shrink-0" />
                          <h4 className="text-base sm:text-lg font-extrabold truncate">
                            {vendorGroup.vendorName}
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-extrabold font-mono-tabular opacity-95">
                          <span>{vStyles.label}</span>
                          <span aria-hidden="true">·</span>
                          <span>Maks. {vendorGroup.maxElapsedHours} jam</span>
                          <span aria-hidden="true">·</span>
                          <span>{vendorGroup.rombonganList.length} Rombongan</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleVendorExpanded(vendorGroup.vendorName)}
                        aria-expanded={isExpanded}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
                      >
                        <span>{isExpanded ? 'Tutup Rombongan' : 'Lihat Rombongan'}</span>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0" />
                        )}
                      </button>
                    </div>

                    {/* Rincian Rombongan pada Vendor tersebut (hanya tampil setelah menekan Lihat Rombongan) */}
                    {isExpanded && (
                      <div className="p-3 sm:p-4 space-y-3 border-t border-slate-900/15">
                        <p className="text-xs font-bold text-slate-700 font-mono-tabular">
                          Mulai tebang vendor di petak ini: {formatDateTimeID(vendorGroup.earliestStartIso)}
                        </p>

                      {vendorGroup.rombonganList.map((entry) => {
                        const { program, stage, elapsedHours, durationLabel, warningMessage } = entry;
                        const rStyles = getStageStyles(stage, 'rombongan');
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

                        return (
                          <div
                            key={program.id}
                            className={`rounded-xl p-3.5 sm:p-4 space-y-2.5 ${rStyles.rombonganBox}`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h4
                                    className={`text-base sm:text-lg font-extrabold ${
                                      !isRegisteredRombongan(program.namaRombongan)
                                        ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                                        : 'text-slate-950'
                                    }`}
                                  >
                                    {program.namaRombongan}
                                  </h4>
                                  <span className="font-mono-tabular text-xs font-extrabold text-slate-700">
                                    Ancakan {program.kodeAncakan}
                                  </span>
                                </div>
                                <p className="mt-0.5 font-mono-tabular text-xs sm:text-sm font-bold text-slate-800">
                                  Mulai: {formatDateTimeID(program.tanggalMulai)}
                                </p>
                              </div>

                              <div className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold whitespace-nowrap ${rStyles.badgeText}`}>
                                <StageIcon stage={stage} />
                                <span>
                                  {stage === 'normal'
                                    ? `Hijau · ${elapsedHours} jam (< 30 jam)`
                                    : stage === 'peringatan'
                                      ? `Kuning · ${elapsedHours} jam (30–36 jam)`
                                      : stage === 'terlambat'
                                        ? `Merah · ${elapsedHours} jam (> 36 jam)`
                                        : `Selesai · ${elapsedHours} jam`}
                                </span>
                              </div>
                            </div>

                            {warningMessage && (
                              <p
                                className={`rounded-lg border px-3 py-2 text-xs font-extrabold ${
                                  stage === 'terlambat'
                                    ? 'border-red-800 bg-red-200 text-red-950'
                                    : 'border-yellow-700 bg-yellow-200 text-slate-950'
                                }`}
                              >
                                {warningMessage}
                              </p>
                            )}

                            <div className="text-xs font-bold text-slate-700 tabular-nums space-y-1">
                              <p>
                                {durationLabel} · Pengawas: {program.createdByName}
                                {program.hasPendingWrites ? ' · Menunggu Sinyal' : ''}
                              </p>
                              {program.catatan && (
                                <p className="font-medium text-slate-800">
                                  Catatan: {program.catatan}
                                </p>
                              )}
                              {program.status === 'selesai' && program.completedAt && (
                                <p className="text-emerald-900">
                                  Diselesaikan oleh {program.completedByName || 'Pengawas'} ·{' '}
                                  {formatDateTimeID(program.completedAt)}
                                </p>
                              )}
                            </div>

                            {/* Aksi Selesaikan / Edit / Hapus sesuai role */}
                            {(canComplete || canEdit || canDelete) && (
                              <div className="pt-2 border-t border-slate-900/10 flex flex-wrap items-center gap-2">
                                {canComplete && confirmCompleteId !== program.id && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmCompleteId(program.id)}
                                    className="min-h-[44px] rounded-xl bg-slate-950 px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800 cursor-pointer"
                                  >
                                    Selesaikan Tebangan
                                  </button>
                                )}

                                {canComplete && confirmCompleteId === program.id && (
                                  <div className="w-full rounded-xl border-2 border-slate-900 bg-white p-3 flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold text-slate-950">
                                      Tandai {program.namaRombongan} (Ancakan {program.kodeAncakan}) selesai?
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setConfirmCompleteId(null)}
                                        disabled={submittingId === program.id}
                                        className="min-h-[40px] rounded-lg border-2 border-slate-900 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
                                      >
                                        Batal
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleConfirmComplete(program)}
                                        disabled={submittingId === program.id}
                                        className="min-h-[40px] rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-800 cursor-pointer"
                                      >
                                        {submittingId === program.id ? 'Menyimpan...' : 'Ya, Selesai'}
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {canEdit && onEdit && (
                                  <button
                                    type="button"
                                    onClick={() => onEdit(program)}
                                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    <span>Edit</span>
                                  </button>
                                )}

                                {canDelete && onDelete && (
                                  <button
                                    type="button"
                                    onClick={() => onDelete(program)}
                                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border-2 border-red-800 bg-white px-3 py-2 text-xs font-extrabold text-red-800 hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>Hapus</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-white flex justify-end">
              <button
                type="button"
                onClick={closePetakModal}
                className="min-h-[46px] rounded-xl border-2 border-slate-900 bg-slate-950 px-5 py-2 text-sm font-extrabold text-white hover:bg-slate-800 cursor-pointer"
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
