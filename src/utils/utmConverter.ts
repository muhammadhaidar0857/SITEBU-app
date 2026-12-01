import { calculateDeadlineInfo, HarvestProgram } from '../types/harvest';

export interface LatLng {
  lat: number;
  lng: number;
}

export type PlotMapDurationCategory =
  | 'durasi_1_2_hari'
  | 'durasi_hari_3'
  | 'durasi_lebih_3_hari'
  | 'selesai'
  | 'belum_jadwal';

export interface PlotDurationVisual {
  category: PlotMapDurationCategory;
  colorHex: '#16A34A' | '#F97316' | '#DC2626' | '#000000' | '#9CA3AF';
  badgeText: string;
  shortLabel: string;
  hariKe: number | null;
  activeCount: number;
  completedCount: number;
  earliestStartIso: string | null;
  vendors: string[];
  rombonganNames: string[];
}

/**
 * Konversi koordinat UTM Zone 48S (WGS84) ke derajat Lintang & Bujur (Latitude / Longitude).
 * Zone 48: Meridian Tengah = 105° Bujur Timur; Southern Hemisphere (S): False Northing = 10.000.000 m.
 */
export function utm48sToLatLng(easting: number, northing: number): LatLng {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = 2 * f - f * f;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const ep2 = e2 / (1 - e2);

  const x = easting - 500000.0;
  const y = northing - 10000000.0;

  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

  const j1 = (3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32;
  const j2 = (21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32;
  const j3 = (151 * Math.pow(e1, 3)) / 96;
  const j4 = (1097 * Math.pow(e1, 4)) / 512;

  const fp =
    mu +
    j1 * Math.sin(2 * mu) +
    j2 * Math.sin(4 * mu) +
    j3 * Math.sin(6 * mu) +
    j4 * Math.sin(8 * mu);

  const sinFp = Math.sin(fp);
  const cosFp = Math.cos(fp);
  const tanFp = Math.tan(fp);

  const C1 = ep2 * cosFp * cosFp;
  const T1 = tanFp * tanFp;
  const R1 = (a * (1 - e2)) / Math.pow(1 - e2 * sinFp * sinFp, 1.5);
  const N1 = a / Math.sqrt(1 - e2 * sinFp * sinFp);
  const D = x / (N1 * k0);

  const q1 = (N1 * tanFp) / R1;
  const q2 = (D * D) / 2;
  const q3 = ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4)) / 24;
  const q4 =
    ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6)) /
    720;

  const latRad = fp - q1 * (q2 - q3 + q4);

  const q5 = D;
  const q6 = ((1 + 2 * T1 + C1) * Math.pow(D, 3)) / 6;
  const q7 =
    ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5)) / 120;

  const lon0 = (105 * Math.PI) / 180;
  const lonRad = lon0 + (q5 - q6 + q7) / cosFp;

  return {
    lat: Number(((latRad * 180) / Math.PI).toFixed(6)),
    lng: Number(((lonRad * 180) / Math.PI).toFixed(6)),
  };
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function normalizeNoBlok(value: string | undefined | null): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}

export function resolvePlotDurationVisual(
  programsForPlot: HarvestProgram[],
  now: Date = new Date()
): PlotDurationVisual {
  if (programsForPlot.length === 0) {
    return {
      category: 'belum_jadwal',
      colorHex: '#9CA3AF',
      badgeText: 'Belum Ada Jadwal',
      shortLabel: 'Belum Jadwal',
      hariKe: null,
      activeCount: 0,
      completedCount: 0,
      earliestStartIso: null,
      vendors: [],
      rombonganNames: [],
    };
  }

  const activePrograms = programsForPlot.filter((p) => p.status !== 'selesai');
  const completedCount = programsForPlot.length - activePrograms.length;
  const vendors = Array.from(
    new Set(programsForPlot.map((p) => (p.vendor || '').trim()).filter(Boolean))
  );
  const rombonganNames = Array.from(
    new Set(programsForPlot.map((p) => p.namaRombongan.trim()).filter(Boolean))
  );

  if (activePrograms.length === 0) {
    return {
      category: 'selesai',
      colorHex: '#000000',
      badgeText: 'Sudah Selesai Tebang',
      shortLabel: 'Selesai',
      hariKe: null,
      activeCount: 0,
      completedCount,
      earliestStartIso: programsForPlot[0].tanggalMulai,
      vendors,
      rombonganNames,
    };
  }

  let earliestIso = activePrograms[0].tanggalMulai;
  let earliestMs = new Date(earliestIso).getTime();
  if (Number.isNaN(earliestMs)) earliestMs = now.getTime();

  for (const prog of activePrograms) {
    const ms = new Date(prog.tanggalMulai).getTime();
    if (!Number.isNaN(ms) && ms < earliestMs) {
      earliestMs = ms;
      earliestIso = prog.tanggalMulai;
    }
  }

  const deadline = calculateDeadlineInfo(earliestIso, 'berjalan', now);
  const hariKe = deadline.hariKe;

  if (hariKe <= 2) {
    return {
      category: 'durasi_1_2_hari',
      colorHex: '#16A34A',
      badgeText: `Durasi ${hariKe} Hari (1–2 Hari)`,
      shortLabel: `${hariKe} Hari`,
      hariKe,
      activeCount: activePrograms.length,
      completedCount,
      earliestStartIso: earliestIso,
      vendors,
      rombonganNames,
    };
  }

  if (hariKe === 3) {
    return {
      category: 'durasi_hari_3',
      colorHex: '#F97316',
      badgeText: 'Durasi Hari ke-3 (Batas Akhir)',
      shortLabel: 'Hari ke-3',
      hariKe: 3,
      activeCount: activePrograms.length,
      completedCount,
      earliestStartIso: earliestIso,
      vendors,
      rombonganNames,
    };
  }

  return {
    category: 'durasi_lebih_3_hari',
    colorHex: '#DC2626',
    badgeText: `Durasi ${hariKe} Hari (> 3 Hari)`,
    shortLabel: `${hariKe} Hari`,
    hariKe,
    activeCount: activePrograms.length,
    completedCount,
    earliestStartIso: earliestIso,
    vendors,
    rombonganNames,
  };
}
