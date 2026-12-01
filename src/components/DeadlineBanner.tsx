import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  calculateDeadlineInfo,
  calculateRombonganDeadlineInfo,
  DeadlineStage,
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
} from '../types/harvest';

interface ProgramWithDeadline {
  program: HarvestProgram;
  stage: DeadlineStage;
}

interface DeadlineBannerProps {
  items: ProgramWithDeadline[];
  now: Date;
  onFilterSelect: (filter: 'all' | 'peringatan' | 'terlambat') => void;
  onSelectPetak: (nomorPetak: string, vendorName?: string) => void;
}

type WarningCardKey =
  | 'ancakan_30_36'
  | 'ancakan_over_36'
  | 'petak_day3'
  | 'petak_over_3d';

interface AncakanWarningEntry {
  id: string;
  nomorPetak: string;
  kodeAncakan: string;
  namaRombongan: string;
  vendorName: string;
  elapsedHours: number;
  durationLabel: string;
}

interface PetakWarningEntry {
  nomorPetak: string;
  hariKe: number;
  elapsedHours: number;
  ancakanList: string[];
  vendorList: string[];
  programCount: number;
}

export const DeadlineBanner: React.FC<DeadlineBannerProps> = ({
  items,
  now,
  onFilterSelect,
  onSelectPetak,
}) => {
  const [selectedCard, setSelectedCard] = useState<WarningCardKey | null>(null);

  const {
    ancakan30to36Items,
    ancakanOver36Items,
    day3Petaks,
    overduePetaks,
  } = useMemo(() => {
    const ancakanWarn: AncakanWarningEntry[] = [];
    const ancakanLate: AncakanWarningEntry[] = [];

    const petakMap = new Map<
      string,
      {
        nomorPetak: string;
        hasActive: boolean;
        earliestStartMs: number;
        earliestStartIso: string;
        ancakanSet: Set<string>;
        vendorSet: Set<string>;
        programCount: number;
      }
    >();

    for (const item of items) {
      const p = item.program;
      const key = (p.nomorPetak || '-').trim().toUpperCase() || '-';
      const startMs = new Date(p.tanggalMulai).getTime();
      const safeStartMs = Number.isNaN(startMs) ? now.getTime() : startMs;

      let acc = petakMap.get(key);
      if (!acc) {
        acc = {
          nomorPetak: key,
          hasActive: p.status === 'berjalan',
          earliestStartMs: safeStartMs,
          earliestStartIso: p.tanggalMulai,
          ancakanSet: new Set<string>(),
          vendorSet: new Set<string>(),
          programCount: 0,
        };
        petakMap.set(key, acc);
      }
      if (p.status === 'berjalan') acc.hasActive = true;
      if (safeStartMs < acc.earliestStartMs) {
        acc.earliestStartMs = safeStartMs;
        acc.earliestStartIso = p.tanggalMulai;
      }
      if (p.kodeAncakan) acc.ancakanSet.add(p.kodeAncakan.trim().toUpperCase());
      acc.vendorSet.add((p.vendor || '').trim() || 'Tanpa Vendor');
      acc.programCount += 1;

      if (p.status === 'berjalan') {
        const romInfo = calculateRombonganDeadlineInfo(p.tanggalMulai, p.status, now);
        const entry: AncakanWarningEntry = {
          id: p.id,
          nomorPetak: key,
          kodeAncakan: (p.kodeAncakan || '-').trim().toUpperCase() || '-',
          namaRombongan: (p.namaRombongan || '-').trim() || '-',
          vendorName: (p.vendor || '').trim() || 'Tanpa Vendor',
          elapsedHours: romInfo.elapsedHours,
          durationLabel: romInfo.durationLabel,
        };
        if (romInfo.stage === 'peringatan') {
          ancakanWarn.push(entry);
        } else if (romInfo.stage === 'terlambat') {
          ancakanLate.push(entry);
        }
      }
    }

    const petakDay3: PetakWarningEntry[] = [];
    const petakOver3: PetakWarningEntry[] = [];

    petakMap.forEach((acc) => {
      if (!acc.hasActive) return;
      const deadline = calculateDeadlineInfo(acc.earliestStartIso, 'berjalan', now);
      const entry: PetakWarningEntry = {
        nomorPetak: acc.nomorPetak,
        hariKe: deadline.hariKe,
        elapsedHours: deadline.elapsedHours,
        ancakanList: Array.from(acc.ancakanSet).sort((a, b) => a.localeCompare(b, 'id')),
        vendorList: Array.from(acc.vendorSet).sort((a, b) => a.localeCompare(b, 'id')),
        programCount: acc.programCount,
      };
      if (deadline.stage === 'peringatan') {
        petakDay3.push(entry);
      } else if (deadline.stage === 'terlambat') {
        petakOver3.push(entry);
      }
    });

    ancakanWarn.sort((a, b) => b.elapsedHours - a.elapsedHours);
    ancakanLate.sort((a, b) => b.elapsedHours - a.elapsedHours);
    petakDay3.sort((a, b) => b.elapsedHours - a.elapsedHours);
    petakOver3.sort((a, b) => b.elapsedHours - a.elapsedHours);

    return {
      ancakan30to36Items: ancakanWarn,
      ancakanOver36Items: ancakanLate,
      day3Petaks: petakDay3,
      overduePetaks: petakOver3,
    };
  }, [items, now]);

  type WarningGroupKey = 'ancakan' | 'petak';

  interface WarningRangeCard {
    key: WarningCardKey;
    groupKey: WarningGroupKey;
    groupTitle: string;
    rangeLabel: string;
    title: string;
    subtitle: string;
    count: number;
    unit: string;
    tone: 'yellow' | 'red';
  }

  const groups: {
    groupKey: WarningGroupKey;
    groupTitle: string;
    groupSubtitle: string;
    unit: string;
    ranges: WarningRangeCard[];
  }[] = [
    {
      groupKey: 'ancakan',
      groupTitle: 'Durasi Ancakan Tebang',
      groupSubtitle: 'Pemisah rentang waktu batas 36 jam',
      unit: 'Ancakan',
      ranges: [
        {
          key: 'ancakan_30_36',
          groupKey: 'ancakan',
          groupTitle: 'Durasi Ancakan Tebang',
          rangeLabel: '> 30 – < 36 Jam',
          title: 'Ancakan Tebang > 30 – < 36 Jam',
          subtitle: 'Peringatan batas 36 jam',
          count: ancakan30to36Items.length,
          unit: 'Ancakan',
          tone: 'yellow',
        },
        {
          key: 'ancakan_over_36',
          groupKey: 'ancakan',
          groupTitle: 'Durasi Ancakan Tebang',
          rangeLabel: '> 36 Jam',
          title: 'Ancakan Tebang > 36 Jam',
          subtitle: 'Melewati batas 36 jam',
          count: ancakanOver36Items.length,
          unit: 'Ancakan',
          tone: 'red',
        },
      ],
    },
    {
      groupKey: 'petak',
      groupTitle: 'Durasi Petakan Tebang',
      groupSubtitle: 'Pemisah rentang waktu batas 3 hari',
      unit: 'Petak',
      ranges: [
        {
          key: 'petak_day3',
          groupKey: 'petak',
          groupTitle: 'Durasi Petakan Tebang',
          rangeLabel: 'Hari ke-3',
          title: 'Petakan Hari ke-3',
          subtitle: 'Batas akhir hari ke-3',
          count: day3Petaks.length,
          unit: 'Petak',
          tone: 'yellow',
        },
        {
          key: 'petak_over_3d',
          groupKey: 'petak',
          groupTitle: 'Durasi Petakan Tebang',
          rangeLabel: '> 3 Hari',
          title: 'Petakan > 3 Hari',
          subtitle: 'Melewati batas 3 hari',
          count: overduePetaks.length,
          unit: 'Petak',
          tone: 'red',
        },
      ],
    },
  ];

  const allRangeCards = groups.flatMap((g) => g.ranges);
  const activeCardMeta = allRangeCards.find((c) => c.key === selectedCard) || null;
  const activeGroup = activeCardMeta
    ? groups.find((g) => g.groupKey === activeCardMeta.groupKey) || null
    : null;

  useEffect(() => {
    if (!activeCardMeta) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedCard(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeCardMeta]);

  const openCardModal = (key: WarningCardKey) => {
    setSelectedCard(key);
  };

  return (
    <section aria-label="2 Kelompok Kartu Peringatan Tebang" className="space-y-3">
      {/* 2 Kelompok Kartu Peringatan dengan Pemisah Rentang Waktu */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {groups.map((group) => {
          return (
            <div
              key={group.groupKey}
              className="rounded-2xl border-2 border-slate-900 bg-white overflow-hidden shadow-sm flex flex-col"
            >
              {/* Header Kelompok */}
              <div className="px-4 py-2.5 border-b-2 border-slate-900 bg-slate-100">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-950 text-center leading-tight">
                  {group.groupTitle}
                </h2>
              </div>

              {/* Pemisah Rentang Waktu pada Masing-Masing Kelompok */}
              <div className="grid grid-cols-2 divide-x-2 divide-slate-900 flex-1">
                {group.ranges.map((card) => {
                  const isSelected = selectedCard === card.key;
                  const isEmpty = card.count === 0;
                  const isYellow = card.tone === 'yellow';

                  const cellClasses = isEmpty
                    ? isYellow
                      ? 'border-t-4 border-t-yellow-400/70 bg-yellow-50/40 hover:bg-yellow-50'
                      : 'border-t-4 border-t-red-600/60 bg-red-50/40 hover:bg-red-50'
                    : isYellow
                      ? isSelected
                        ? 'border-t-4 border-t-yellow-600 bg-yellow-200'
                        : 'border-t-4 border-t-yellow-500 bg-yellow-100 hover:bg-yellow-200/80'
                      : isSelected
                        ? 'border-t-4 border-t-red-900 bg-red-200'
                        : 'border-t-4 border-t-red-700 bg-red-100 hover:bg-red-200/80';

                  const countColor = isEmpty
                    ? 'text-slate-600'
                    : isYellow
                      ? 'text-yellow-950'
                      : 'text-red-900';

                  return (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() => openCardModal(card.key)}
                      aria-haspopup="dialog"
                      aria-expanded={isSelected}
                      className={`text-left p-3 sm:p-3.5 flex flex-col justify-between transition-colors cursor-pointer min-h-[104px] ${cellClasses}`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-extrabold text-slate-950 leading-snug">
                            {card.rangeLabel}
                          </p>
                          <p className="mt-0.5 text-[11px] font-bold text-slate-700">
                            {card.subtitle}
                          </p>
                        </div>
                        {isYellow ? (
                          <AlertTriangle
                            className={`h-4 w-4 shrink-0 mt-0.5 ${
                              isEmpty ? 'text-yellow-700/70' : 'text-yellow-800'
                            }`}
                          />
                        ) : (
                          <AlertOctagon
                            className={`h-4 w-4 shrink-0 mt-0.5 ${
                              isEmpty ? 'text-red-700/70' : 'text-red-800'
                            }`}
                          />
                        )}
                      </div>

                      <div className="mt-3 flex items-end justify-between gap-1.5">
                        <p
                          className={`font-mono-tabular text-2xl sm:text-3xl font-extrabold leading-none ${countColor}`}
                        >
                          {card.count}
                          <span className="ml-1 text-xs font-extrabold text-slate-800">
                            {card.unit}
                          </span>
                        </p>
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-slate-900 whitespace-nowrap">
                          <span>Detail</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Mode Pop-Up Detail Saat Salah Satu Rentang Waktu Kartu Peringatan Ditekan */}
      {activeCardMeta &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-3 sm:p-5"
            onClick={() => setSelectedCard(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="warning-modal-title"
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-2xl max-h-[88vh] flex flex-col rounded-3xl border-2 bg-white shadow-2xl overflow-hidden ${
                activeCardMeta.tone === 'yellow'
                  ? 'border-yellow-700'
                  : 'border-red-900'
              }`}
            >
              {/* Header Pop-Up */}
              <div
                className={`px-4 sm:px-5 py-3.5 sm:py-4 flex items-start justify-between gap-3 border-b-2 ${
                  activeCardMeta.tone === 'yellow'
                    ? 'border-yellow-700 bg-yellow-300 text-slate-950'
                    : 'border-red-900 bg-red-700 text-white'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {activeCardMeta.tone === 'yellow' ? (
                      <AlertTriangle className="h-5 w-5 shrink-0" />
                    ) : (
                      <AlertOctagon className="h-5 w-5 shrink-0" />
                    )}
                    <h3
                      id="warning-modal-title"
                      className="text-base sm:text-lg font-extrabold leading-snug"
                    >
                      {activeCardMeta.title} ({activeCardMeta.count} {activeCardMeta.unit})
                    </h3>
                  </div>
                  <p className="mt-1 text-xs font-bold opacity-90">
                    Ketuk salah satu item di bawah untuk langsung membuka detail petak yang dituju.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCard(null)}
                  aria-label="Tutup pop-up peringatan"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-black/15 hover:bg-black/25 cursor-pointer shrink-0"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Pemisah / Pilihan Rentang Waktu di Dalam Pop-Up Kelompok */}
              {activeGroup && (
                <div className="border-b-2 border-slate-200 bg-white px-4 sm:px-5 py-2.5 flex items-center gap-2">
                  {activeGroup.ranges.map((rangeTab) => {
                    const isTabActive = rangeTab.key === activeCardMeta.key;
                    const activeTabClass =
                      rangeTab.tone === 'yellow'
                        ? 'border-yellow-700 bg-yellow-300 text-slate-950'
                        : 'border-red-900 bg-red-700 text-white';

                    return (
                      <button
                        key={rangeTab.key}
                        type="button"
                        onClick={() => setSelectedCard(rangeTab.key)}
                        className={`flex-1 min-h-[40px] rounded-xl border-2 px-3 py-1.5 text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                          isTabActive
                            ? activeTabClass
                            : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-slate-900'
                        }`}
                      >
                        {rangeTab.rangeLabel} ({rangeTab.count})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Konten Pop-Up yang Mudah Discroll & Dibaca */}
              <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5 flex-1 bg-slate-50">
                {activeCardMeta.count === 0 ? (
                  <div className="rounded-2xl border-2 border-emerald-700 bg-emerald-50 px-4 py-6 flex items-center justify-center gap-2.5 text-center text-sm font-extrabold text-emerald-950">
                    <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                    <span>
                      Tidak ada {activeCardMeta.unit.toLowerCase()} pada kategori peringatan ini saat ini.
                    </span>
                  </div>
                ) : activeCardMeta.key === 'ancakan_30_36' ||
                  activeCardMeta.key === 'ancakan_over_36' ? (
                  <div className="space-y-2.5">
                    {(activeCardMeta.key === 'ancakan_30_36'
                      ? ancakan30to36Items
                      : ancakanOver36Items
                    ).map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => {
                          setSelectedCard(null);
                          onSelectPetak(entry.nomorPetak, entry.vendorName);
                        }}
                        className={`w-full text-left rounded-2xl border-2 bg-white p-3.5 sm:p-4 transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                          activeCardMeta.tone === 'yellow'
                            ? 'border-yellow-700 hover:bg-yellow-50'
                            : 'border-red-800 hover:bg-red-50'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="font-mono-tabular text-sm sm:text-base font-extrabold text-slate-950">
                            Petak{' '}
                            <span
                              className={
                                entry.nomorPetak !== '-' && !isRegisteredPetak(entry.nomorPetak)
                                  ? UNREGISTERED_PETAK_TEXT_CLASS
                                  : undefined
                              }
                            >
                              {entry.nomorPetak}
                            </span>{' '}
                            · Ancakan {entry.kodeAncakan}
                          </p>
                          <p className="text-xs sm:text-sm font-bold text-slate-800">
                            <span
                              className={
                                entry.namaRombongan !== '-' &&
                                !isRegisteredRombongan(entry.namaRombongan)
                                  ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                                  : undefined
                              }
                            >
                              {entry.namaRombongan}
                            </span>{' '}
                            ({entry.vendorName})
                          </p>
                          <p
                            className={`font-mono-tabular text-xs font-extrabold ${
                              activeCardMeta.tone === 'yellow' ? 'text-yellow-900' : 'text-red-800'
                            }`}
                          >
                            {entry.durationLabel}
                          </p>
                        </div>
                        <span className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-slate-900/20 bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-950 whitespace-nowrap shrink-0">
                          <span>Buka</span>
                          <ArrowRight className="h-4 w-4" />
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(activeCardMeta.key === 'petak_day3' ? day3Petaks : overduePetaks).map(
                      (petak) => (
                        <button
                          key={petak.nomorPetak}
                          type="button"
                          onClick={() => {
                            setSelectedCard(null);
                            onSelectPetak(petak.nomorPetak);
                          }}
                          className={`w-full text-left rounded-2xl border-2 bg-white p-3.5 sm:p-4 transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                            activeCardMeta.tone === 'yellow'
                              ? 'border-yellow-700 hover:bg-yellow-50'
                              : 'border-red-800 hover:bg-red-50'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="font-mono-tabular text-sm sm:text-base font-extrabold text-slate-950">
                              Petak{' '}
                              <span
                                className={
                                  petak.nomorPetak !== '-' && !isRegisteredPetak(petak.nomorPetak)
                                    ? UNREGISTERED_PETAK_TEXT_CLASS
                                    : undefined
                                }
                              >
                                {petak.nomorPetak}
                              </span>{' '}
                              · Hari ke-{petak.hariKe} ({petak.elapsedHours} jam)
                            </p>
                            <p className="text-xs sm:text-sm font-bold text-slate-800">
                              Ancakan: {petak.ancakanList.join(', ')}
                            </p>
                            <p className="text-xs font-semibold text-slate-700">
                              Vendor: {petak.vendorList.join(', ')} ({petak.programCount} romb.)
                            </p>
                          </div>
                          <span className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-slate-900/20 bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-950 whitespace-nowrap shrink-0">
                            <span>Buka</span>
                            <ArrowRight className="h-4 w-4" />
                          </span>
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Footer Pop-Up */}
              <div className="border-t-2 border-slate-200 bg-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCard(null)}
                  className="min-h-[44px] rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
                >
                  Tutup
                </button>
                {(activeCardMeta.key === 'petak_day3' || activeCardMeta.key === 'petak_over_3d') &&
                  activeCardMeta.count > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const target =
                          activeCardMeta.key === 'petak_day3' ? 'peringatan' : 'terlambat';
                        setSelectedCard(null);
                        onFilterSelect(target);
                      }}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <span>Filter Semua di Monitoring</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
              </div>
            </motion.div>
          </div>,
          document.body
        )}
    </section>
  );
};
