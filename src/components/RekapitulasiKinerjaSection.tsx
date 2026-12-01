import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlertOctagon,
  AlertTriangle,
  CalendarRange,
  Download,
  PieChart as PieChartIcon,
  RotateCcw,
} from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import {
  calculateDeadlineInfo,
  formatDateTimeID,
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
  UserProfile,
} from '../types/harvest';

interface RekapitulasiKinerjaSectionProps {
  programs: HarvestProgram[];
  users: UserProfile[];
  now: Date;
}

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

const MS_PER_HOUR = 1000 * 60 * 60;
const MS_PER_DAY = MS_PER_HOUR * 24;
const ROMBONGAN_MAX_HOURS = 36;
const PETAK_MAX_HOURS = 72;

interface WeekRangeOption {
  weekNumber: number;
  startDay: number;
  endDay: number;
  label: string;
}

interface SupervisorSummaryRow {
  key: string;
  namaPengawas: string;
  nipPengawas?: string;
  totalPrograms: number;
  uniquePetakCount: number;
  uniqueAncakanCount: number;
  uniqueRombonganCount: number;
  sedangBerjalan: number;
  peringatanHari3: number;
  selesaiTepatWaktu: number;
  terlambat: number;
  persentaseTepatWaktu: number;
  evaluatedCount: number;
}

interface OverduePetakSummary {
  nomorPetak: string;
  ancakanList: string[];
  vendorList: string[];
  lastVendor: string;
  rombonganCount: number;
  supervisorList: string[];
  earliestStartIso: string;
  latestEndIso: string;
  durasiHari: number;
  elapsedHours: number;
  elapsedMinutes: number;
  overdueDays: number;
}

interface OverdueRombonganSummary {
  id: string;
  namaRombongan: string;
  namaVendor: string;
  nomorPetak: string;
  kodeAncakan: string;
  namaPengawas: string;
  nipPengawas?: string;
  tanggalMulai: string;
  completedIso: string;
  elapsedHours: number;
  elapsedMinutes: number;
  overdueHours: number;
  overdueMinutes: number;
  diffMs: number;
}

function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

function getWeeksForMonth(year: number, month1Based: number): WeekRangeOption[] {
  const totalDays = getDaysInMonth(year, month1Based);
  const shortMonth = MONTH_NAMES_ID[month1Based - 1]?.slice(0, 3) || '';
  const weeks: WeekRangeOption[] = [];

  for (let start = 1, w = 1; start <= totalDays; start += 7, w++) {
    const end = Math.min(start + 6, totalDays);
    weeks.push({
      weekNumber: w,
      startDay: start,
      endDay: end,
      label: `Minggu ke-${w} (${start}–${end} ${shortMonth})`,
    });
  }
  return weeks;
}

function parseUnknownTimestampMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const toDateFn = (value as { toDate?: () => Date }).toDate;
    if (typeof toDateFn === 'function') {
      const d = toDateFn();
      const ms = d.getTime();
      return Number.isNaN(ms) ? null : ms;
    }
  }
  return null;
}

function resolveProgramEndInfo(
  program: HarvestProgram,
  now: Date
): { endMs: number; endIso: string } {
  if (program.status === 'selesai') {
    if (program.completedAt) {
      const completedMs = new Date(program.completedAt).getTime();
      if (!Number.isNaN(completedMs)) {
        return { endMs: completedMs, endIso: program.completedAt };
      }
    }
    const updatedMs = parseUnknownTimestampMs(program.updatedAt);
    if (updatedMs !== null) {
      return { endMs: updatedMs, endIso: new Date(updatedMs).toISOString() };
    }
  }
  return { endMs: now.getTime(), endIso: now.toISOString() };
}

function parseProgramDateParts(tanggalMulai: string): {
  year: number;
  month: number;
  day: number;
} | null {
  const date = new Date(tanggalMulai);
  if (!Number.isNaN(date.getTime())) {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
    };
  }
  const match = tanggalMulai.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
    };
  }
  return null;
}

export const RekapitulasiKinerjaSection: React.FC<RekapitulasiKinerjaSectionProps> = ({
  programs,
  users,
  now,
}) => {
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const currentWeek = Math.ceil(now.getDate() / 7);

  const [periodMode, setPeriodMode] = useState<'period' | 'todate'>('period');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number | 'all'>(currentMonth);
  const [selectedWeek, setSelectedWeek] = useState<number | 'all'>(currentWeek);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([currentYear, currentYear - 1]);
    for (const p of programs) {
      const parts = parseProgramDateParts(p.tanggalMulai);
      if (parts) set.add(parts.year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [programs, currentYear]);

  const weekOptions = useMemo(() => {
    if (selectedMonth === 'all') return [];
    return getWeeksForMonth(selectedYear, selectedMonth);
  }, [selectedYear, selectedMonth]);

  const activeWeekObj = useMemo(() => {
    if (selectedMonth === 'all' || selectedWeek === 'all') return null;
    return weekOptions.find((w) => w.weekNumber === selectedWeek) || null;
  }, [selectedMonth, selectedWeek, weekOptions]);

  const todayFullDateID = useMemo(() => {
    const monthName = MONTH_NAMES_ID[now.getMonth()] || '';
    return `${now.getDate()} ${monthName} ${now.getFullYear()}`;
  }, [now]);

  const periodLabel = useMemo(() => {
    if (periodMode === 'todate') {
      return `To Date (Awal s/d ${todayFullDateID})`;
    }
    if (selectedMonth === 'all') {
      return `Tahun ${selectedYear} (Semua Bulan)`;
    }
    const monthName = MONTH_NAMES_ID[selectedMonth - 1] || '';
    if (activeWeekObj) {
      return `Minggu ke-${activeWeekObj.weekNumber} (${activeWeekObj.startDay}–${activeWeekObj.endDay} ${monthName} ${selectedYear})`;
    }
    return `Bulan ${monthName} ${selectedYear}`;
  }, [periodMode, todayFullDateID, selectedYear, selectedMonth, activeWeekObj]);

  const isDefaultCurrentPeriod =
    periodMode === 'period' &&
    selectedYear === currentYear &&
    selectedMonth === currentMonth &&
    selectedWeek === currentWeek;

  const handleResetToCurrent = () => {
    setPeriodMode('period');
    setSelectedYear(currentYear);
    setSelectedMonth(currentMonth);
    setSelectedWeek(currentWeek);
  };

  const handleMonthChange = (val: string) => {
    if (val === 'all') {
      setSelectedMonth('all');
      setSelectedWeek('all');
      return;
    }
    const m = Number(val);
    setSelectedMonth(m);
    if (selectedWeek !== 'all') {
      const maxWeek = getWeeksForMonth(selectedYear, m).length;
      if (selectedWeek > maxWeek) {
        setSelectedWeek(maxWeek);
      }
    }
  };

  const periodPrograms = useMemo(() => {
    if (periodMode === 'todate') {
      const nowMs = now.getTime();
      return programs.filter((p) => {
        const startMs = new Date(p.tanggalMulai).getTime();
        if (Number.isNaN(startMs)) return true;
        return startMs <= nowMs;
      });
    }

    return programs.filter((p) => {
      const parts = parseProgramDateParts(p.tanggalMulai);
      if (!parts) return false;
      if (parts.year !== selectedYear) return false;
      if (selectedMonth !== 'all' && parts.month !== selectedMonth) return false;
      if (activeWeekObj) {
        if (parts.day < activeWeekObj.startDay || parts.day > activeWeekObj.endDay) {
          return false;
        }
      }
      return true;
    });
  }, [periodMode, programs, now, selectedYear, selectedMonth, activeWeekObj]);

  const { kpi, supervisorRows, overdueFinishedPetaks, overdueFinishedRombongans } = useMemo(() => {
    let totalPrograms = 0;
    let peringatanHari3 = 0;
    let tepatWaktuCount = 0;
    let selesaiTotalCount = 0;
    let terlambatCount = 0;
    let terlambatBerjalanCount = 0;
    let terlambatSelesaiCount = 0;
    let sedangBerjalanTotal = 0;

    const userByUid = new Map<string, UserProfile>();
    for (const u of users) {
      userByUid.set(u.uid, u);
      if (u.docId) userByUid.set(u.docId, u);
    }

    const supervisorMap = new Map<
      string,
      {
        namaPengawas: string;
        nipPengawas?: string;
        totalPrograms: number;
        petakSet: Set<string>;
        ancakanSet: Set<string>;
        rombonganSet: Set<string>;
        sedangBerjalan: number;
        peringatanHari3: number;
        selesaiTepatWaktu: number;
        terlambat: number;
      }
    >();

    const petakAccMap = new Map<
      string,
      {
        nomorPetak: string;
        allSelesai: boolean;
        ancakanSet: Set<string>;
        vendorSet: Set<string>;
        lastVendor: string;
        supervisorSet: Set<string>;
        rombonganCount: number;
        earliestStartMs: number;
        earliestStartIso: string;
        latestEndMs: number;
        latestEndIso: string;
      }
    >();

    const rombonganOverdueList: OverdueRombonganSummary[] = [];

    for (const p of periodPrograms) {
      totalPrograms++;
      const deadline = calculateDeadlineInfo(p.tanggalMulai, p.status, now);
      const startMsRaw = new Date(p.tanggalMulai).getTime();
      const safeStartMs = Number.isNaN(startMsRaw) ? now.getTime() : startMsRaw;
      const { endMs, endIso } = resolveProgramEndInfo(p, now);

      const matchedUser = p.createdByUid ? userByUid.get(p.createdByUid) : undefined;
      const resolvedName =
        (matchedUser?.nama || matchedUser?.displayName || p.createdByName || 'Pengawas').trim() ||
        'Pengawas';
      const resolvedNip = matchedUser?.nip;
      const supervisorKey = resolvedName.toLowerCase();

      let entry = supervisorMap.get(supervisorKey);
      if (!entry) {
        entry = {
          namaPengawas: resolvedName,
          nipPengawas: resolvedNip,
          totalPrograms: 0,
          petakSet: new Set<string>(),
          ancakanSet: new Set<string>(),
          rombonganSet: new Set<string>(),
          sedangBerjalan: 0,
          peringatanHari3: 0,
          selesaiTepatWaktu: 0,
          terlambat: 0,
        };
        supervisorMap.set(supervisorKey, entry);
      } else if (!entry.nipPengawas && resolvedNip) {
        entry.nipPengawas = resolvedNip;
      }

      entry.totalPrograms++;
      const normalizedPetak = (p.nomorPetak || '-').trim().toUpperCase() || '-';
      const normalizedAncakan = (p.kodeAncakan || '-').trim().toUpperCase() || '-';
      const normalizedVendor = (p.vendor || '').trim() || 'Tanpa Vendor';

      entry.petakSet.add(normalizedPetak);
      entry.ancakanSet.add(`${normalizedPetak}::${normalizedAncakan}`);
      entry.rombonganSet.add((p.namaRombongan || '-').trim().toLowerCase());

      let petakAcc = petakAccMap.get(normalizedPetak);
      if (!petakAcc) {
        petakAcc = {
          nomorPetak: normalizedPetak,
          allSelesai: p.status === 'selesai',
          ancakanSet: new Set<string>(),
          vendorSet: new Set<string>(),
          lastVendor: normalizedVendor,
          supervisorSet: new Set<string>(),
          rombonganCount: 0,
          earliestStartMs: safeStartMs,
          earliestStartIso: p.tanggalMulai,
          latestEndMs: endMs,
          latestEndIso: endIso,
        };
        petakAccMap.set(normalizedPetak, petakAcc);
      }
      if (p.status !== 'selesai') {
        petakAcc.allSelesai = false;
      }
      petakAcc.ancakanSet.add(normalizedAncakan);
      petakAcc.vendorSet.add(normalizedVendor);
      petakAcc.supervisorSet.add(resolvedName);
      petakAcc.rombonganCount++;
      if (safeStartMs < petakAcc.earliestStartMs) {
        petakAcc.earliestStartMs = safeStartMs;
        petakAcc.earliestStartIso = p.tanggalMulai;
      }
      if (endMs > petakAcc.latestEndMs) {
        petakAcc.latestEndMs = endMs;
        petakAcc.latestEndIso = endIso;
        petakAcc.lastVendor = normalizedVendor;
      }

      const diffMs = Math.max(0, endMs - safeStartMs);

      if (p.status === 'selesai') {
        selesaiTotalCount++;
        if (diffMs < ROMBONGAN_MAX_HOURS * MS_PER_HOUR) {
          tepatWaktuCount++;
          entry.selesaiTepatWaktu++;
        } else {
          terlambatCount++;
          terlambatSelesaiCount++;
          entry.terlambat++;
        }

        if (diffMs > ROMBONGAN_MAX_HOURS * MS_PER_HOUR) {
          const totalMins = Math.floor(diffMs / (1000 * 60));
          const elapsedHours = Math.floor(totalMins / 60);
          const elapsedMinutes = totalMins % 60;
          const overdueTotalMins = Math.max(1, totalMins - ROMBONGAN_MAX_HOURS * 60);
          rombonganOverdueList.push({
            id: p.id,
            namaRombongan: (p.namaRombongan || '-').trim() || '-',
            namaVendor: normalizedVendor,
            nomorPetak: normalizedPetak,
            kodeAncakan: normalizedAncakan,
            namaPengawas: resolvedName,
            nipPengawas: resolvedNip,
            tanggalMulai: p.tanggalMulai,
            completedIso: endIso,
            elapsedHours,
            elapsedMinutes,
            overdueHours: Math.floor(overdueTotalMins / 60),
            overdueMinutes: overdueTotalMins % 60,
            diffMs,
          });
        }
      } else {
        sedangBerjalanTotal++;
        entry.sedangBerjalan++;

        if (deadline.stage === 'peringatan') {
          peringatanHari3++;
          entry.peringatanHari3++;
        }
        if (diffMs > ROMBONGAN_MAX_HOURS * MS_PER_HOUR) {
          terlambatCount++;
          terlambatBerjalanCount++;
          entry.terlambat++;
        }
      }
    }

    let petakOnTimeCount = 0;
    let petakLateCount = 0;
    let petakActiveWithin3Count = 0;
    const petakOverdueList: OverduePetakSummary[] = [];

    for (const item of petakAccMap.values()) {
      const diffMs = Math.max(0, item.latestEndMs - item.earliestStartMs);
      const durasiHari = Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
      const isOver3Days = diffMs > PETAK_MAX_HOURS * MS_PER_HOUR && durasiHari > 3;

      if (item.allSelesai) {
        if (isOver3Days) {
          petakLateCount++;
          const totalMins = Math.floor(diffMs / (1000 * 60));
          petakOverdueList.push({
            nomorPetak: item.nomorPetak,
            ancakanList: Array.from(item.ancakanSet).sort((a, b) => a.localeCompare(b, 'id')),
            vendorList: Array.from(item.vendorSet).sort((a, b) => a.localeCompare(b, 'id')),
            lastVendor: item.lastVendor,
            rombonganCount: item.rombonganCount,
            supervisorList: Array.from(item.supervisorSet).sort((a, b) => a.localeCompare(b, 'id')),
            earliestStartIso: item.earliestStartIso,
            latestEndIso: item.latestEndIso,
            durasiHari,
            elapsedHours: Math.floor(totalMins / 60),
            elapsedMinutes: totalMins % 60,
            overdueDays: durasiHari - 3,
          });
        } else {
          petakOnTimeCount++;
        }
      } else {
        if (isOver3Days) {
          petakLateCount++;
        } else {
          petakActiveWithin3Count++;
        }
      }
    }

    petakOverdueList.sort((a, b) => {
      if (b.elapsedHours !== a.elapsedHours) return b.elapsedHours - a.elapsedHours;
      return a.nomorPetak.localeCompare(b.nomorPetak, 'id');
    });

    rombonganOverdueList.sort((a, b) => {
      if (b.diffMs !== a.diffMs) return b.diffMs - a.diffMs;
      return a.namaRombongan.localeCompare(b.namaRombongan, 'id');
    });

    const petakTotalCount = petakAccMap.size;
    const petakEvaluatedCount = petakOnTimeCount + petakLateCount;
    let petakOnTimePercent = 0;
    let petakLatePercent = 0;
    if (petakEvaluatedCount > 0) {
      petakOnTimePercent = Math.round((petakOnTimeCount / petakEvaluatedCount) * 100);
      if (petakOnTimeCount > 0 && petakLateCount > 0) {
        petakOnTimePercent = Math.min(99, Math.max(1, petakOnTimePercent));
      }
      petakLatePercent = 100 - petakOnTimePercent;
    }

    const evaluatedTotal = tepatWaktuCount + terlambatCount;
    const onTimePercentTotal =
      evaluatedTotal > 0 ? Math.round((tepatWaktuCount / evaluatedTotal) * 100) : 0;

    let ancakanOnTimePercent = 0;
    let ancakanLatePercent = 0;
    if (evaluatedTotal > 0) {
      ancakanOnTimePercent = onTimePercentTotal;
      if (tepatWaktuCount > 0 && terlambatCount > 0) {
        ancakanOnTimePercent = Math.min(99, Math.max(1, ancakanOnTimePercent));
      }
      ancakanLatePercent = 100 - ancakanOnTimePercent;
    }
    const ancakanActiveWithin36Count = Math.max(0, sedangBerjalanTotal - terlambatBerjalanCount);

    const rows: SupervisorSummaryRow[] = Array.from(supervisorMap.entries())
      .map(([key, item]) => {
        const evalCount = item.selesaiTepatWaktu + item.terlambat;
        const pct =
          evalCount > 0 ? Math.round((item.selesaiTepatWaktu / evalCount) * 100) : 0;
        return {
          key,
          namaPengawas: item.namaPengawas,
          nipPengawas: item.nipPengawas,
          totalPrograms: item.totalPrograms,
          uniquePetakCount: item.petakSet.size,
          uniqueAncakanCount: item.ancakanSet.size,
          uniqueRombonganCount: item.rombonganSet.size,
          sedangBerjalan: item.sedangBerjalan,
          peringatanHari3: item.peringatanHari3,
          selesaiTepatWaktu: item.selesaiTepatWaktu,
          terlambat: item.terlambat,
          persentaseTepatWaktu: pct,
          evaluatedCount: evalCount,
        };
      })
      .sort((a, b) => {
        if (b.totalPrograms !== a.totalPrograms) {
          return b.totalPrograms - a.totalPrograms;
        }
        return a.namaPengawas.localeCompare(b.namaPengawas, 'id');
      });

    return {
      kpi: {
        totalPrograms,
        peringatanHari3,
        tepatWaktuCount,
        onTimePercentTotal,
        evaluatedTotal,
        selesaiTotalCount,
        terlambatCount,
        terlambatBerjalanCount,
        terlambatSelesaiCount,
        sedangBerjalanTotal,
        petakTotalCount,
        petakEvaluatedCount,
        petakOnTimeCount,
        petakLateCount,
        petakActiveWithin3Count,
        petakOnTimePercent,
        petakLatePercent,
        ancakanOnTimePercent,
        ancakanLatePercent,
        ancakanActiveWithin36Count,
      },
      supervisorRows: rows,
      overdueFinishedPetaks: petakOverdueList,
      overdueFinishedRombongans: rombonganOverdueList,
    };
  }, [periodPrograms, users, now]);

  const handleSavePdf = () => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const marginX = 14;
    const contentWidth = pageWidth - marginX * 2;

    // Header Banner SITEBU
    doc.setFillColor(15, 46, 26); // #0F2E1A
    doc.roundedRect(marginX, 12, contentWidth, 24, 3, 3, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('SITEBU - Sistem Informasi Tebang Tebu', marginX + 5, 20.5);

    doc.setFontSize(10.5);
    doc.text('Rekapitulasi Kinerja Tebang', marginX + 5, 26.5);

    const pdfPeriodLabel = periodLabel.replace(/–/g, '-');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Periode: ${pdfPeriodLabel}`, marginX + 5, 32.5);
    doc.text(
      `Dicetak: ${formatDateTimeID(now.toISOString())}`,
      pageWidth - marginX - 5,
      32.5,
      { align: 'right' }
    );

    // 2 Kartu Ringkasan Utama (Petak Maks. Hari ke-3 & Ancakan < 36 Jam)
    const cardGap = 4;
    const cardWidth = (contentWidth - cardGap) / 2;
    const cardY = 41;
    const cardHeight = 25;

    const cards = [
      {
        title: 'Penyelesaian Petak Tebangan (Maks. Hari ke-3)',
        value:
          kpi.petakEvaluatedCount > 0
            ? `${kpi.petakOnTimePercent}% (${kpi.petakOnTimeCount}/${kpi.petakEvaluatedCount} Petak)`
            : '0% (Belum ada selesai)',
        sub: `${kpi.petakLateCount} terlambat > 3 hari · ${kpi.petakActiveWithin3Count} aktif hari 1-3 (Total ${kpi.petakTotalCount} petak)`,
        fill: [236, 253, 245] as [number, number, number],
        border: [4, 120, 87] as [number, number, number],
        titleColor: [6, 78, 59] as [number, number, number],
        valueColor: [6, 95, 70] as [number, number, number],
      },
      {
        title: 'Penyelesaian Ancakan Tebang (< 36 Jam)',
        value:
          kpi.evaluatedTotal > 0
            ? `${kpi.ancakanOnTimePercent}% (${kpi.tepatWaktuCount}/${kpi.evaluatedTotal} Ancakan)`
            : '0% (Belum ada selesai)',
        sub: `${kpi.terlambatCount} terlambat > 36 jam · ${kpi.ancakanActiveWithin36Count} aktif < 36 jam (Total ${kpi.totalPrograms} ancakan)`,
        fill: [248, 250, 252] as [number, number, number],
        border: [15, 23, 42] as [number, number, number],
        titleColor: [51, 65, 85] as [number, number, number],
        valueColor: [9, 9, 11] as [number, number, number],
      },
    ];

    cards.forEach((card, idx) => {
      const x = marginX + idx * (cardWidth + cardGap);
      doc.setFillColor(...card.fill);
      doc.setDrawColor(...card.border);
      doc.setLineWidth(0.5);
      doc.roundedRect(x, cardY, cardWidth, cardHeight, 2.5, 2.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...card.titleColor);
      doc.text(card.title, x + 4, cardY + 6.5);

      doc.setFontSize(13);
      doc.setTextColor(...card.valueColor);
      doc.text(card.value, x + 4, cardY + 14.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...card.titleColor);
      doc.text(card.sub, x + 4, cardY + 21);
    });

    // Judul Tabel
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Rekapitulasi per Pengawas (${supervisorRows.length} pengawas)`,
      marginX,
      74
    );

    const bodyRows = supervisorRows.map((row, index) => [
      String(index + 1),
      row.nipPengawas ? `${row.namaPengawas}\nNIP: ${row.nipPengawas}` : row.namaPengawas,
      `${row.totalPrograms} Program\n(${row.uniquePetakCount} Petak / ${row.uniqueRombonganCount} Romb.)`,
      row.peringatanHari3 > 0
        ? `${row.sedangBerjalan} (${row.peringatanHari3} Hari ke-3)`
        : String(row.sedangBerjalan),
      String(row.selesaiTepatWaktu),
      String(row.terlambat),
      row.evaluatedCount > 0 ? `${row.persentaseTepatWaktu}%` : '-',
    ]);

    autoTable(doc, {
      startY: 77,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'No',
          'Nama Pengawas',
          'Total (Petak / Rombongan)',
          'Sedang Berjalan',
          'Selesai Tepat Waktu (< 36 Jam)',
          'Terlambat (> 36 Jam)',
          'Tepat Waktu (%)',
        ],
      ],
      body:
        bodyRows.length > 0
          ? bodyRows
          : [['-', `Belum ada program tebang pada periode ${pdfPeriodLabel}`, '-', '-', '-', '-', '-']],
      foot:
        bodyRows.length > 0
          ? [
              [
                '',
                'TOTAL KESELURUHAN',
                `${kpi.totalPrograms} Program`,
                String(kpi.sedangBerjalanTotal),
                String(kpi.tepatWaktuCount),
                String(kpi.terlambatCount),
                kpi.evaluatedTotal > 0 ? `${kpi.onTimePercentTotal}%` : '-',
              ],
            ]
          : undefined,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2.5,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'left',
      },
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        1: { cellWidth: 42 },
        2: { cellWidth: 40 },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
      },
    });

    const pageHeight = doc.internal.pageSize.getHeight();
    const docWithAutoTable = doc as jsPDF & {
      lastAutoTable?: { finalY?: number };
    };

    const getNextStartY = (offsetMm: number, minRoomMm: number) => {
      const lastY = docWithAutoTable.lastAutoTable?.finalY ?? 120;
      const proposedY = lastY + offsetMm;
      if (proposedY > pageHeight - minRoomMm) {
        doc.addPage();
        return 16;
      }
      return proposedY;
    };

    // Lampiran 1: Petak Selesai > 3 Hari
    const petakSectionY = getNextStartY(9, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(153, 27, 27);
    doc.text(
      `Lampiran 1: Petak Selesai Lebih dari 3 Hari (${overdueFinishedPetaks.length} petak)`,
      marginX,
      petakSectionY
    );

    const petakPdfRows = overdueFinishedPetaks.map((item, idx) => [
      String(idx + 1),
      `Petak ${item.nomorPetak}\nAncakan: ${item.ancakanList.join(', ')}`,
      `${item.vendorList.join(', ')}\n(${item.rombonganCount} rombongan)`,
      `Mulai: ${formatDateTimeID(item.earliestStartIso)}\nSelesai: ${formatDateTimeID(item.latestEndIso)}`,
      `${item.durasiHari} Hari (${item.elapsedHours}j ${item.elapsedMinutes}m)\n+${item.overdueDays} hr lewat batas`,
      item.supervisorList.join(', '),
    ]);

    autoTable(doc, {
      startY: petakSectionY + 3,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'No',
          'Petak & Ancakan',
          'Vendor & Rombongan',
          'Waktu Mulai - Selesai',
          'Durasi',
          'Pengawas',
        ],
      ],
      body:
        petakPdfRows.length > 0
          ? petakPdfRows
          : [['-', 'Tidak ada petak yang selesai lebih dari 3 hari pada periode ini.', '-', '-', '-', '-']],
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        cellPadding: 2.2,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [153, 27, 27],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { cellWidth: 28 },
        2: { cellWidth: 40 },
        3: { cellWidth: 42 },
        4: { cellWidth: 32 },
        5: { cellWidth: 'auto' },
      },
      willDrawCell: (data) => {
        if (
          data.section === 'body' &&
          data.column.index === 2 &&
          overdueFinishedPetaks.length > 0 &&
          overdueFinishedPetaks[data.row.index]
        ) {
          data.cell.text = [];
        }
      },
      didDrawCell: (data) => {
        if (data.section !== 'body' || data.column.index !== 2) return;
        const item = overdueFinishedPetaks[data.row.index];
        if (!item) return;

        const padX = 2.2;
        const startX = data.cell.x + padX;
        const maxX = data.cell.x + data.cell.width - padX;
        let curX = startX;
        let curY = data.cell.y + 4.7;
        const lineHeight = 3.2;

        doc.setFontSize(7.5);

        item.vendorList.forEach((vendorName, vIdx) => {
          const isLastVendor = vendorName === item.lastVendor;

          if (vIdx > 0) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(15, 23, 42);
            const commaW = doc.getTextWidth(', ');
            if (curX + commaW > maxX) {
              curX = startX;
              curY += lineHeight;
            }
            doc.text(', ', curX, curY);
            curX += commaW;
          }

          doc.setFont('helvetica', isLastVendor ? 'bold' : 'normal');
          const vendorW = doc.getTextWidth(vendorName);
          if (curX > startX && curX + vendorW > maxX) {
            curX = startX;
            curY += lineHeight;
          }

          if (isLastVendor) {
            doc.setTextColor(185, 28, 28);
            doc.text(vendorName, curX, curY);
            doc.setDrawColor(185, 28, 28);
            doc.setLineWidth(0.25);
            doc.line(curX, curY + 0.55, curX + vendorW, curY + 0.55);
          } else {
            doc.setTextColor(15, 23, 42);
            doc.text(vendorName, curX, curY);
          }
          curX += vendorW;
        });

        curY += lineHeight + 0.3;
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(`(${item.rombonganCount} rombongan)`, startX, curY);
      },
    });

    // Lampiran 2: Rombongan & Vendor Selesai > 36 Jam
    const rombonganSectionY = getNextStartY(9, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(153, 27, 27);
    doc.text(
      `Lampiran 2: Rombongan & Vendor Selesai Melebihi 36 Jam (${overdueFinishedRombongans.length} rombongan)`,
      marginX,
      rombonganSectionY
    );

    const rombonganPdfRows = overdueFinishedRombongans.map((item, idx) => [
      String(idx + 1),
      item.namaRombongan,
      item.namaVendor,
      `${item.nomorPetak} / ${item.kodeAncakan}`,
      `Mulai: ${formatDateTimeID(item.tanggalMulai)}\nSelesai: ${formatDateTimeID(item.completedIso)}`,
      `${item.elapsedHours} jam ${item.elapsedMinutes} mnt\n(+${item.overdueHours}j ${item.overdueMinutes}m > 36j)`,
      item.nipPengawas ? `${item.namaPengawas}\nNIP: ${item.nipPengawas}` : item.namaPengawas,
    ]);

    autoTable(doc, {
      startY: rombonganSectionY + 3,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'No',
          'Nama Rombongan',
          'Nama Vendor',
          'Petak / Ancakan',
          'Waktu Mulai - Selesai',
          'Durasi Tebang',
          'Pengawas',
        ],
      ],
      body:
        rombonganPdfRows.length > 0
          ? rombonganPdfRows
          : [['-', 'Tidak ada rombongan yang selesai tebang melebihi 36 jam pada periode ini.', '-', '-', '-', '-', '-']],
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.3,
        cellPadding: 2.2,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [153, 27, 27],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { cellWidth: 28 },
        2: { cellWidth: 30 },
        3: { cellWidth: 22 },
        4: { cellWidth: 38 },
        5: { cellWidth: 29 },
        6: { cellWidth: 'auto' },
      },
    });

    const pad = (n: number) => String(n).padStart(2, '0');
    const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const pdfName =
      periodMode === 'todate'
        ? `Rekapitulasi_Kinerja_Tebang_ToDate_${ymd}.pdf`
        : `Rekapitulasi_Kinerja_Tebang_${ymd}.pdf`;

    doc.save(pdfName);
    setPdfFeedback(`File PDF berhasil dibuat dan diunduh: ${pdfName}`);
    window.setTimeout(() => {
      setPdfFeedback((prev) =>
        prev?.includes(pdfName) ? null : prev
      );
    }, 5000);
  };

  return (
    <section
      id="rekap-kinerja-section"
      aria-label="Rekapitulasi Kinerja Tebang"
      className="print-area rounded-3xl border-2 border-slate-900 bg-white p-5 sm:p-6 space-y-5 shadow-sm"
    >
      {/* Header Judul + Tombol Simpan / Cetak PDF */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b-2 border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-emerald-800">
            <CalendarRange className="h-4 w-4 shrink-0" />
            <span>SITEBU · Ringkasan Kinerja Tebang</span>
          </div>
          <h2 className="mt-1 text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950">
            Rekapitulasi Kinerja Tebang
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm font-bold text-slate-700">
            Periode Aktif: <span className="text-slate-950">{periodLabel}</span>
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          {!isDefaultCurrentPeriod && (
            <button
              type="button"
              onClick={handleResetToCurrent}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3.5 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-4 w-4 shrink-0" />
              <span>Periode Saat Ini</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSavePdf}
            className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Cetak / Simpan PDF</span>
          </button>
        </div>
      </div>

      {pdfFeedback && (
        <div
          role="status"
          className="no-print rounded-xl border-2 border-emerald-800 bg-emerald-50 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-emerald-950"
        >
          {pdfFeedback}
        </div>
      )}

      {/* 1. Filter Periode: Pilihan Per Periode (Minggu/Bulan/Tahun) & To Date */}
      <div className="no-print rounded-2xl border-2 border-slate-300 bg-slate-50 p-3.5 sm:p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border-2 border-slate-900 bg-white p-1">
            <button
              type="button"
              onClick={() => setPeriodMode('period')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                periodMode === 'period'
                  ? 'bg-slate-950 text-white'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              Minggu / Bulan / Tahun
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('todate')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                periodMode === 'todate'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              To Date (Awal – Saat Ini)
            </button>
          </div>
        </div>

        {periodMode === 'todate' ? (
          <div className="rounded-xl border-2 border-emerald-700 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-emerald-950">
            Menampilkan seluruh rekapitulasi kinerja tebang dari awal data tercatat hingga saat ini ({todayFullDateID}).
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="rekap-week"
                className="block text-xs font-extrabold uppercase tracking-wide text-slate-800"
              >
                Minggu
              </label>
              <select
                id="rekap-week"
                value={selectedMonth === 'all' ? 'all' : String(selectedWeek)}
                disabled={selectedMonth === 'all'}
                onChange={(e) => {
                  const v = e.target.value;
                  setSelectedWeek(v === 'all' ? 'all' : Number(v));
                }}
                className="mt-1 w-full min-h-[46px] rounded-xl border-2 border-slate-900 bg-white px-3 py-2 text-sm font-bold text-slate-950 disabled:bg-slate-200 disabled:text-slate-500 focus:border-emerald-700 focus:outline-none"
              >
                <option value="all">
                  {selectedMonth === 'all' ? 'Semua Minggu (1 Tahun)' : 'Semua Minggu (1 Bulan)'}
                </option>
                {weekOptions.map((w) => (
                  <option key={w.weekNumber} value={String(w.weekNumber)}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rekap-month"
                className="block text-xs font-extrabold uppercase tracking-wide text-slate-800"
              >
                Bulan
              </label>
              <select
                id="rekap-month"
                value={selectedMonth === 'all' ? 'all' : String(selectedMonth)}
                onChange={(e) => handleMonthChange(e.target.value)}
                className="mt-1 w-full min-h-[46px] rounded-xl border-2 border-slate-900 bg-white px-3 py-2 text-sm font-bold text-slate-950 focus:border-emerald-700 focus:outline-none"
              >
                <option value="all">Semua Bulan</option>
                {MONTH_NAMES_ID.map((name, idx) => (
                  <option key={name} value={String(idx + 1)}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="rekap-year"
                className="block text-xs font-extrabold uppercase tracking-wide text-slate-800"
              >
                Tahun
              </label>
              <select
                id="rekap-year"
                value={String(selectedYear)}
                onChange={(e) => {
                  const y = Number(e.target.value);
                  setSelectedYear(y);
                  if (selectedMonth !== 'all' && selectedWeek !== 'all') {
                    const maxW = getWeeksForMonth(y, selectedMonth).length;
                    if (selectedWeek > maxW) setSelectedWeek(maxW);
                  }
                }}
                className="mt-1 w-full min-h-[46px] rounded-xl border-2 border-slate-900 bg-white px-3 py-2 font-mono-tabular text-sm font-bold text-slate-950 focus:border-emerald-700 focus:outline-none"
              >
                {yearOptions.map((year) => (
                  <option key={year} value={String(year)}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 2. Dua Diagram Donat Ringkasan Penyelesaian (Petak <= 3 Hari & Ancakan < 36 Jam) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Diagram 1: Persentase Penyelesaian Petak Tebangan Maksimal Hari Ketiga */}
        <div className="rounded-2xl border-2 border-slate-900 bg-white p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-start gap-2.5">
              <div className="rounded-xl bg-emerald-800 p-2 text-white shrink-0">
                <PieChartIcon className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-950">
                  Penyelesaian Petak Tebangan (Maks. Hari ke-3)
                </h3>
                <p className="text-xs font-semibold text-slate-600 tabular-nums">
                  Persentase petak selesai tepat waktu maksimal hari ke-3 (&le; 3 hari)
                </p>
              </div>
            </div>

            <span className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono-tabular text-xs font-extrabold text-slate-900 shrink-0">
              {kpi.petakTotalCount} Petak
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            <div className="sm:col-span-5 relative h-[180px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      kpi.petakEvaluatedCount > 0
                        ? [
                            {
                              name: 'Selesai Maks. Hari ke-3',
                              value: kpi.petakOnTimeCount,
                              percent: kpi.petakOnTimePercent,
                              color: '#15803D',
                            },
                            {
                              name: 'Terlambat (> 3 Hari)',
                              value: kpi.petakLateCount,
                              percent: kpi.petakLatePercent,
                              color: '#DC2626',
                            },
                          ].filter((d) => d.value > 0)
                        : [{ name: 'Belum Dinilai', value: 1, percent: 0, color: '#E2E8F0' }]
                    }
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="58%"
                    outerRadius="88%"
                    paddingAngle={kpi.petakEvaluatedCount > 0 ? 2 : 0}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  >
                    {(kpi.petakEvaluatedCount > 0
                      ? [
                          {
                            name: 'Selesai Maks. Hari ke-3',
                            value: kpi.petakOnTimeCount,
                            color: '#15803D',
                          },
                          {
                            name: 'Terlambat (> 3 Hari)',
                            value: kpi.petakLateCount,
                            color: '#DC2626',
                          },
                        ].filter((d) => d.value > 0)
                      : [{ name: 'Belum Dinilai', value: 1, color: '#E2E8F0' }]
                    ).map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  {kpi.petakEvaluatedCount > 0 && (
                    <Tooltip
                      formatter={(_value, _name, props) => {
                        const row = props?.payload as
                          | { name: string; value: number; percent: number }
                          | undefined;
                        if (!row) return ['', ''];
                        return [`${row.percent}% (${row.value} petak)`, row.name];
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
                  )}
                </PieChart>
              </ResponsiveContainer>

              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                <span className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-slate-950 leading-none">
                  {kpi.petakOnTimePercent}%
                </span>
                <span className="mt-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-600">
                  Maks. Hari ke-3
                </span>
              </div>
            </div>

            <div className="sm:col-span-7 space-y-2">
              <div className="rounded-xl border-2 border-emerald-700 bg-emerald-50 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 rounded-xs shrink-0 bg-emerald-700"
                  />
                  <span className="text-xs font-extrabold text-emerald-950">
                    Selesai Maks. Hari ke-3
                  </span>
                </div>
                <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-emerald-900 shrink-0">
                  {kpi.petakOnTimeCount} petak ({kpi.petakOnTimePercent}%)
                </span>
              </div>

              <div className="rounded-xl border-2 border-red-700 bg-red-50 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 rounded-xs shrink-0 bg-red-600"
                  />
                  <span className="text-xs font-extrabold text-red-950">
                    Terlambat (&gt; 3 Hari)
                  </span>
                </div>
                <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-red-900 shrink-0">
                  {kpi.petakLateCount} petak ({kpi.petakLatePercent}%)
                </span>
              </div>

              <p className="text-[11px] font-bold text-slate-600 tabular-nums pt-0.5">
                Dinilai: {kpi.petakEvaluatedCount} petak · Masih berjalan hari 1–3:{' '}
                <strong className="text-slate-900">{kpi.petakActiveWithin3Count} petak</strong>
              </p>
            </div>
          </div>
        </div>

        {/* Diagram 2: Persentase Penyelesaian Ancakan Tebang < 36 Jam */}
        <div className="rounded-2xl border-2 border-slate-900 bg-white p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-start gap-2.5">
              <div className="rounded-xl bg-slate-950 p-2 text-white shrink-0">
                <PieChartIcon className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-950">
                  Penyelesaian Ancakan Tebang (&lt; 36 Jam)
                </h3>
                <p className="text-xs font-semibold text-slate-600 tabular-nums">
                  Persentase ancakan/rombongan selesai dengan durasi &lt; 36 jam
                </p>
              </div>
            </div>

            <span className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 font-mono-tabular text-xs font-extrabold text-slate-900 shrink-0">
              {kpi.totalPrograms} Ancakan
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            <div className="sm:col-span-5 relative h-[180px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      kpi.evaluatedTotal > 0
                        ? [
                            {
                              name: 'Selesai < 36 Jam',
                              value: kpi.tepatWaktuCount,
                              percent: kpi.ancakanOnTimePercent,
                              color: '#15803D',
                            },
                            {
                              name: 'Terlambat (> 36 Jam)',
                              value: kpi.terlambatCount,
                              percent: kpi.ancakanLatePercent,
                              color: '#DC2626',
                            },
                          ].filter((d) => d.value > 0)
                        : [{ name: 'Belum Dinilai', value: 1, percent: 0, color: '#E2E8F0' }]
                    }
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="58%"
                    outerRadius="88%"
                    paddingAngle={kpi.evaluatedTotal > 0 ? 2 : 0}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  >
                    {(kpi.evaluatedTotal > 0
                      ? [
                          {
                            name: 'Selesai < 36 Jam',
                            value: kpi.tepatWaktuCount,
                            color: '#15803D',
                          },
                          {
                            name: 'Terlambat (> 36 Jam)',
                            value: kpi.terlambatCount,
                            color: '#DC2626',
                          },
                        ].filter((d) => d.value > 0)
                      : [{ name: 'Belum Dinilai', value: 1, color: '#E2E8F0' }]
                    ).map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  {kpi.evaluatedTotal > 0 && (
                    <Tooltip
                      formatter={(_value, _name, props) => {
                        const row = props?.payload as
                          | { name: string; value: number; percent: number }
                          | undefined;
                        if (!row) return ['', ''];
                        return [`${row.percent}% (${row.value} ancakan)`, row.name];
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
                  )}
                </PieChart>
              </ResponsiveContainer>

              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                <span className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-slate-950 leading-none">
                  {kpi.ancakanOnTimePercent}%
                </span>
                <span className="mt-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-600">
                  Durasi &lt; 36 Jam
                </span>
              </div>
            </div>

            <div className="sm:col-span-7 space-y-2">
              <div className="rounded-xl border-2 border-emerald-700 bg-emerald-50 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 rounded-xs shrink-0 bg-emerald-700"
                  />
                  <span className="text-xs font-extrabold text-emerald-950">
                    Selesai &lt; 36 Jam
                  </span>
                </div>
                <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-emerald-900 shrink-0">
                  {kpi.tepatWaktuCount} ancakan ({kpi.ancakanOnTimePercent}%)
                </span>
              </div>

              <div className="rounded-xl border-2 border-red-700 bg-red-50 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 rounded-xs shrink-0 bg-red-600"
                  />
                  <span className="text-xs font-extrabold text-red-950">
                    Terlambat (&gt; 36 Jam)
                  </span>
                </div>
                <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-red-900 shrink-0">
                  {kpi.terlambatCount} ancakan ({kpi.ancakanLatePercent}%)
                </span>
              </div>

              <p className="text-[11px] font-bold text-slate-600 tabular-nums pt-0.5">
                Dinilai: {kpi.evaluatedTotal} ancakan · Masih berjalan &lt; 36 jam:{' '}
                <strong className="text-slate-900">{kpi.ancakanActiveWithin36Count} ancakan</strong>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Tabel Rekapitulasi per Pengawas */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-950">
            Rekapitulasi per Pengawas
          </h3>
          <span className="text-xs font-bold text-slate-600 tabular-nums">
            {supervisorRows.length} pengawas tercatat pada periode ini
          </span>
        </div>

        <div className="overflow-x-auto rounded-2xl border-2 border-slate-900">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-slate-900 bg-slate-950 text-xs font-extrabold text-white">
                <th className="py-3 px-3.5 whitespace-nowrap">Nama Pengawas</th>
                <th className="py-3 px-3.5 whitespace-nowrap">Total (Petak / Rombongan)</th>
                <th className="py-3 px-3.5 text-right whitespace-nowrap">Sedang Berjalan</th>
                <th className="py-3 px-3.5 text-right whitespace-nowrap">Selesai Tepat Waktu (&lt; 36 Jam)</th>
                <th className="py-3 px-3.5 text-right whitespace-nowrap">Terlambat (&gt; 36 Jam)</th>
                <th className="py-3 px-3.5 text-right whitespace-nowrap">Persentase Tepat Waktu (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs sm:text-sm bg-white">
              {supervisorRows.map((row) => (
                <tr key={row.key} className="hover:bg-slate-50">
                  <td className="py-3 px-3.5">
                    <p className="font-extrabold text-slate-950">{row.namaPengawas}</p>
                    {row.nipPengawas && (
                      <p className="font-mono-tabular text-[11px] font-bold text-slate-600">
                        NIP: {row.nipPengawas}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-3.5 whitespace-nowrap">
                    <p className="font-mono-tabular font-extrabold text-slate-950">
                      {row.totalPrograms} Program
                    </p>
                    <p className="font-mono-tabular text-[11px] font-bold text-slate-600">
                      {row.uniquePetakCount} Petak · {row.uniqueRombonganCount} Rombongan
                    </p>
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular font-extrabold text-slate-900 whitespace-nowrap">
                    {row.sedangBerjalan}
                    {row.peringatanHari3 > 0 && (
                      <span className="block text-[11px] font-bold text-orange-700">
                        ({row.peringatanHari3} Hari ke-3)
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular font-extrabold text-emerald-800 whitespace-nowrap">
                    {row.selesaiTepatWaktu}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular font-extrabold text-red-800 whitespace-nowrap">
                    {row.terlambat}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular whitespace-nowrap">
                    <span
                      className={`font-extrabold ${
                        row.evaluatedCount === 0
                          ? 'text-slate-500'
                          : row.persentaseTepatWaktu >= 80
                            ? 'text-emerald-800'
                            : row.persentaseTepatWaktu >= 50
                              ? 'text-orange-800'
                              : 'text-red-800'
                      }`}
                    >
                      {row.evaluatedCount > 0 ? `${row.persentaseTepatWaktu}%` : '-'}
                    </span>
                  </td>
                </tr>
              ))}

              {supervisorRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm font-semibold text-slate-600">
                    Belum ada program tebang yang dimulai pada periode {periodLabel}.
                  </td>
                </tr>
              )}
            </tbody>
            {supervisorRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-900 bg-slate-100 text-xs sm:text-sm font-extrabold text-slate-950">
                  <td className="py-3 px-3.5">TOTAL KESELURUHAN</td>
                  <td className="py-3 px-3.5 font-mono-tabular whitespace-nowrap">
                    {kpi.totalPrograms} Program
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular whitespace-nowrap">
                    {kpi.sedangBerjalanTotal}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular text-emerald-900 whitespace-nowrap">
                    {kpi.tepatWaktuCount}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular text-red-900 whitespace-nowrap">
                    {kpi.terlambatCount}
                  </td>
                  <td className="py-3 px-3.5 text-right font-mono-tabular whitespace-nowrap">
                    {kpi.evaluatedTotal > 0 ? `${kpi.onTimePercentTotal}%` : '-'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* 4. Lampiran Keterlambatan Penyelesaian (Petak > 3 Hari & Rombongan/Vendor > 36 Jam) */}
      <div className="space-y-4 pt-1">
        {/* Lampiran 1: Petak Selesai > 3 Hari */}
        <div className="rounded-2xl border-2 border-red-800 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50 border-b-2 border-red-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <AlertOctagon className="h-5 w-5 text-red-700 shrink-0" />
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-red-950">
                  Lampiran: Petak Selesai Lebih dari 3 Hari (&gt; 3 Hari)
                </h3>
                <p className="text-xs font-bold text-red-900">
                  Daftar petak yang telah selesai dengan total durasi tebang melebihi batas 3 hari (72 jam).
                </p>
              </div>
            </div>
            <span className="font-mono-tabular rounded-lg border-2 border-red-800 bg-white px-2.5 py-1 text-xs font-extrabold text-red-900">
              {overdueFinishedPetaks.length} Petak
            </span>
          </div>

          {overdueFinishedPetaks.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-slate-900 bg-slate-900 text-xs font-extrabold text-white">
                    <th className="py-2.5 px-3 text-center whitespace-nowrap">No</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Nomor Petak &amp; Ancakan</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Vendor &amp; Rombongan</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Waktu Mulai – Selesai</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Durasi Penyelesaian</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Pengawas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs sm:text-sm bg-white">
                  {overdueFinishedPetaks.map((item, idx) => (
                    <tr key={item.nomorPetak} className="hover:bg-red-50/40">
                      <td className="py-2.5 px-3 text-center font-mono-tabular font-bold text-slate-700">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-extrabold text-slate-950">
                          Petak{' '}
                          <span
                            className={
                              item.nomorPetak !== '-' && !isRegisteredPetak(item.nomorPetak)
                                ? UNREGISTERED_PETAK_TEXT_CLASS
                                : undefined
                            }
                          >
                            {item.nomorPetak}
                          </span>
                        </p>
                        <p className="font-mono-tabular text-[11px] font-bold text-slate-600">
                          Ancakan: {item.ancakanList.join(', ')}
                        </p>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900">
                          {item.vendorList.map((vendorName, vIdx) => {
                            const isLastVendor = vendorName === item.lastVendor;
                            return (
                              <React.Fragment key={vendorName}>
                                {vIdx > 0 && <span className="text-slate-500">, </span>}
                                <span
                                  className={
                                    isLastVendor
                                      ? 'font-extrabold text-red-700 underline decoration-red-700 decoration-2 underline-offset-2'
                                      : undefined
                                  }
                                  title={
                                    isLastVendor
                                      ? 'Vendor terakhir yang menyelesaikan tebangan di petak ini'
                                      : undefined
                                  }
                                >
                                  {vendorName}
                                </span>
                              </React.Fragment>
                            );
                          })}
                        </p>
                        <p className="font-mono-tabular text-[11px] font-bold text-slate-600">
                          {item.rombonganCount} Rombongan
                        </p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-xs font-semibold text-slate-800">
                        <p>Mulai: {formatDateTimeID(item.earliestStartIso)}</p>
                        <p>Selesai: {formatDateTimeID(item.latestEndIso)}</p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <p className="font-mono-tabular font-extrabold text-red-800">
                          {item.durasiHari} Hari ({item.elapsedHours} jam {item.elapsedMinutes} mnt)
                        </p>
                        <p className="font-mono-tabular text-[11px] font-bold text-red-700">
                          +{item.overdueDays} hari melewati batas 3 hari
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">
                        {item.supervisorList.join(', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-4 py-5 text-center text-xs sm:text-sm font-bold text-emerald-900 bg-emerald-50/60">
              Tidak ada petak yang selesai lebih dari 3 hari pada periode {periodLabel}.
            </div>
          )}
        </div>

        {/* Lampiran 2: Rombongan & Nama Vendor Selesai > 36 Jam */}
        <div className="rounded-2xl border-2 border-red-800 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-red-50 border-b-2 border-red-800 px-4 py-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-700 shrink-0" />
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-red-950">
                  Lampiran: Rombongan &amp; Vendor Selesai Melebihi 36 Jam (&gt; 36 Jam)
                </h3>
                <p className="text-xs font-bold text-red-900">
                  Daftar rombongan beserta nama vendor yang menyelesaikan tebangan melebihi batas waktu 36 jam.
                </p>
              </div>
            </div>
            <span className="font-mono-tabular rounded-lg border-2 border-red-800 bg-white px-2.5 py-1 text-xs font-extrabold text-red-900">
              {overdueFinishedRombongans.length} Rombongan
            </span>
          </div>

          {overdueFinishedRombongans.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-slate-900 bg-slate-900 text-xs font-extrabold text-white">
                    <th className="py-2.5 px-3 text-center whitespace-nowrap">No</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Nama Rombongan</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Nama Vendor</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Petak / Ancakan</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Waktu Mulai – Selesai</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Durasi Tebang</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Pengawas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs sm:text-sm bg-white">
                  {overdueFinishedRombongans.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-red-50/40">
                      <td className="py-2.5 px-3 text-center font-mono-tabular font-bold text-slate-700">
                        {idx + 1}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-extrabold ${
                          item.namaRombongan !== '-' &&
                          !isRegisteredRombongan(item.namaRombongan)
                            ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                            : 'text-slate-950'
                        }`}
                      >
                        {item.namaRombongan}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">
                        {item.namaVendor}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular font-bold text-slate-800">
                        <span
                          className={
                            item.nomorPetak !== '-' && !isRegisteredPetak(item.nomorPetak)
                              ? UNREGISTERED_PETAK_TEXT_CLASS
                              : undefined
                          }
                        >
                          {item.nomorPetak}
                        </span>{' '}
                        / {item.kodeAncakan}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono-tabular text-xs font-semibold text-slate-800">
                        <p>Mulai: {formatDateTimeID(item.tanggalMulai)}</p>
                        <p>Selesai: {formatDateTimeID(item.completedIso)}</p>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <p className="font-mono-tabular font-extrabold text-red-800">
                          {item.elapsedHours} jam {item.elapsedMinutes} mnt
                        </p>
                        <p className="font-mono-tabular text-[11px] font-bold text-red-700">
                          +{item.overdueHours} jam {item.overdueMinutes} mnt lewat 36 jam
                        </p>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900">{item.namaPengawas}</p>
                        {item.nipPengawas && (
                          <p className="font-mono-tabular text-[11px] font-bold text-slate-600">
                            NIP: {item.nipPengawas}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-4 py-5 text-center text-xs sm:text-sm font-bold text-emerald-900 bg-emerald-50/60">
              Tidak ada rombongan yang selesai tebang melebihi 36 jam pada periode {periodLabel}.
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
