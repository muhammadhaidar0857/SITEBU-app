import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, CloudOff, MapPin, Save, Users, X } from 'lucide-react';
import {
  FIELD_LIMITS,
  getDefaultDateTimeLocal,
  HarvestProgram,
  isRegisteredPetak,
  isRegisteredRombongan,
  KEPALA_ROMBONG_OPTIONS,
  NO_BLOK_OPTIONS,
  ProgramStatus,
  UNREGISTERED_PETAK_TEXT_CLASS,
  UNREGISTERED_ROMBONGAN_TEXT_CLASS,
  VENDOR_OPTIONS,
} from '../types/harvest';

interface ProgramFormViewProps {
  mode: 'create' | 'edit';
  initialData?: HarvestProgram | null;
  workerName?: string;
  isOnline: boolean;
  isAdmin: boolean;
  onSubmit: (values: {
    namaRombongan: string;
    vendor: string;
    nomorPetak: string;
    kodeAncakan: string;
    tanggalMulai: string;
    catatan?: string;
    status?: ProgramStatus;
  }) => Promise<void>;
  onCancel?: () => void;
}

function renderHighlightedMatch(text: string, query: string): React.ReactNode {
  const cleanQuery = query.trim();
  if (!cleanQuery) return text;
  const idx = text.toLowerCase().indexOf(cleanQuery.toLowerCase());
  if (idx === -1) return text;
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + cleanQuery.length);
  const after = text.slice(idx + cleanQuery.length);
  return (
    <>
      {before}
      <mark className="bg-emerald-200 text-slate-950 rounded px-0.5">{match}</mark>
      {after}
    </>
  );
}

export const ProgramFormView: React.FC<ProgramFormViewProps> = ({
  mode,
  initialData,
  workerName,
  isOnline,
  isAdmin,
  onSubmit,
  onCancel,
}) => {
  const [namaRombongan, setNamaRombongan] = useState(initialData?.namaRombongan || '');
  const [vendor, setVendor] = useState(initialData?.vendor || '');
  const [nomorPetak, setNomorPetak] = useState(initialData?.nomorPetak || '');
  const [kodeAncakan, setKodeAncakan] = useState(initialData?.kodeAncakan || '');
  const [tanggalMulai, setTanggalMulai] = useState(
    initialData?.tanggalMulai || getDefaultDateTimeLocal(0)
  );
  const [catatan, setCatatan] = useState(initialData?.catatan || '');
  const [status, setStatus] = useState<ProgramStatus>(initialData?.status || 'berjalan');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const rombonganBoxRef = useRef<HTMLDivElement | null>(null);

  const [petakSuggestionsOpen, setPetakSuggestionsOpen] = useState(false);
  const [petakHighlightedIndex, setPetakHighlightedIndex] = useState(-1);
  const petakBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialData) {
      setNamaRombongan(initialData.namaRombongan);
      setVendor(initialData.vendor || '');
      setNomorPetak(initialData.nomorPetak);
      setKodeAncakan(initialData.kodeAncakan);
      setTanggalMulai(initialData.tanggalMulai);
      setCatatan(initialData.catatan || '');
      setStatus(initialData.status);
    }
  }, [initialData]);

  useEffect(() => {
    if (!suggestionsOpen && !petakSuggestionsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        suggestionsOpen &&
        rombonganBoxRef.current &&
        !rombonganBoxRef.current.contains(e.target as Node)
      ) {
        setSuggestionsOpen(false);
        setHighlightedIndex(-1);
      }
      if (
        petakSuggestionsOpen &&
        petakBoxRef.current &&
        !petakBoxRef.current.contains(e.target as Node)
      ) {
        setPetakSuggestionsOpen(false);
        setPetakHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [suggestionsOpen, petakSuggestionsOpen]);

  const rombonganSuggestions = useMemo(() => {
    const q = namaRombongan.trim().toLowerCase();
    if (!q) {
      return [...KEPALA_ROMBONG_OPTIONS];
    }
    const startsWithMatches: string[] = [];
    const containsMatches: string[] = [];
    for (const option of KEPALA_ROMBONG_OPTIONS) {
      const lower = option.toLowerCase();
      if (lower.startsWith(q)) {
        startsWithMatches.push(option);
      } else if (lower.includes(q)) {
        containsMatches.push(option);
      }
    }
    return [...startsWithMatches, ...containsMatches];
  }, [namaRombongan]);

  const hasTypedRombongan = namaRombongan.trim().length > 0;
  const isUnregisteredNewRombongan =
    hasTypedRombongan && !isRegisteredRombongan(namaRombongan);
  const isExactRegisteredMatch =
    hasTypedRombongan &&
    KEPALA_ROMBONG_OPTIONS.some(
      (opt) => opt.toLowerCase() === namaRombongan.trim().toLowerCase()
    );

  const shouldShowSuggestions =
    suggestionsOpen &&
    rombonganSuggestions.length > 0 &&
    !(isExactRegisteredMatch && rombonganSuggestions.length === 1);

  const handleSelectSuggestion = (selectedName: string) => {
    setNamaRombongan(selectedName);
    setSuggestionsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleRombonganKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!shouldShowSuggestions) {
      if (e.key === 'ArrowDown' && rombonganSuggestions.length > 0) {
        setSuggestionsOpen(true);
        setHighlightedIndex(0);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < rombonganSuggestions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : rombonganSuggestions.length - 1
      );
    } else if (e.key === 'Enter' && highlightedIndex >= 0) {
      e.preventDefault();
      handleSelectSuggestion(rombonganSuggestions[highlightedIndex]);
    } else if (e.key === 'Escape') {
      setSuggestionsOpen(false);
      setHighlightedIndex(-1);
    }
  };

  const petakMatchResult = useMemo(() => {
    const q = nomorPetak.trim().replace(/\s+/g, ' ').toLowerCase();
    const qCompact = q.replace(/\s+/g, '');
    if (!q) {
      return {
        totalMatches: NO_BLOK_OPTIONS.length,
        visibleOptions: NO_BLOK_OPTIONS.slice(0, 80),
      };
    }
    const startsWithMatches: string[] = [];
    const containsMatches: string[] = [];
    for (const option of NO_BLOK_OPTIONS) {
      const lower = option.toLowerCase();
      const compact = lower.replace(/\s+/g, '');
      if (lower.startsWith(q) || compact.startsWith(qCompact)) {
        startsWithMatches.push(option);
      } else if (lower.includes(q) || compact.includes(qCompact)) {
        containsMatches.push(option);
      }
    }
    const allMatches = [...startsWithMatches, ...containsMatches];
    return {
      totalMatches: allMatches.length,
      visibleOptions: allMatches.slice(0, 80),
    };
  }, [nomorPetak]);

  const normalizedPetakInput = nomorPetak.trim().replace(/\s+/g, ' ').toLowerCase();
  const hasTypedPetak = normalizedPetakInput.length > 0;
  const isUnregisteredNewPetak = hasTypedPetak && !isRegisteredPetak(nomorPetak);
  const isExactRegisteredPetak =
    hasTypedPetak &&
    NO_BLOK_OPTIONS.some((opt) => opt.toLowerCase() === normalizedPetakInput);

  const shouldShowPetakSuggestions =
    petakSuggestionsOpen &&
    petakMatchResult.visibleOptions.length > 0 &&
    !(isExactRegisteredPetak && petakMatchResult.totalMatches === 1);

  const handleSelectPetakSuggestion = (selectedPetak: string) => {
    setNomorPetak(selectedPetak.toUpperCase());
    setPetakSuggestionsOpen(false);
    setPetakHighlightedIndex(-1);
  };

  const handlePetakKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const visibleCount = petakMatchResult.visibleOptions.length;
    if (!shouldShowPetakSuggestions) {
      if (e.key === 'ArrowDown' && visibleCount > 0) {
        setPetakSuggestionsOpen(true);
        setPetakHighlightedIndex(0);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPetakHighlightedIndex((prev) => (prev < visibleCount - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPetakHighlightedIndex((prev) => (prev > 0 ? prev - 1 : visibleCount - 1));
    } else if (e.key === 'Enter' && petakHighlightedIndex >= 0) {
      e.preventDefault();
      handleSelectPetakSuggestion(petakMatchResult.visibleOptions[petakHighlightedIndex]);
    } else if (e.key === 'Escape') {
      setPetakSuggestionsOpen(false);
      setPetakHighlightedIndex(-1);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuggestionsOpen(false);
    setPetakSuggestionsOpen(false);

    if (
      !namaRombongan.trim() ||
      !vendor.trim() ||
      !nomorPetak.trim() ||
      !kodeAncakan.trim() ||
      !tanggalMulai
    ) {
      setError(
        'Nama Rombongan, Nama Vendor, Nomor Petak, Kode Ancakan, dan Tanggal/Jam Mulai wajib diisi.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        namaRombongan,
        vendor,
        nomorPetak,
        kodeAncakan,
        tanggalMulai,
        catatan,
        status: mode === 'edit' && isAdmin ? status : undefined,
      });
      if (mode === 'create') {
        setNamaRombongan('');
        setVendor('');
        setNomorPetak('');
        setKodeAncakan('');
        setTanggalMulai(getDefaultDateTimeLocal(0));
        setCatatan('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan program tebang.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-3xl border-2 border-slate-900 bg-white p-5 sm:p-8 shadow-sm">
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950">
            {mode === 'create' ? 'Input Program Tebang Baru' : 'Edit Program Tebang'}
          </h2>
          <p className="mt-1 text-sm font-medium text-slate-700">
            Pastikan nomor petak dan kode ancakan sesuai papan blok lapangan.
          </p>
          {mode === 'create' && workerName && (
            <p className="mt-1.5 text-xs font-extrabold text-emerald-900">
              Petugas Pencatat: {workerName} (tercatat otomatis)
            </p>
          )}
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Tutup form"
            className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-slate-900 text-slate-950 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {!isOnline && (
        <div className="mt-4 flex items-start gap-3 rounded-2xl border-2 border-amber-800 bg-amber-100 p-4 text-sm font-bold text-slate-950">
          <CloudOff className="h-5 w-5 shrink-0 mt-0.5" />
          <span>
            Mode Offline aktif — Data akan langsung disimpan secara lokal di perangkat dan ditandai &ldquo;Menunggu Sinyal&rdquo; hingga internet kembali.
          </span>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-2xl border-2 border-red-700 bg-red-50 p-4 text-sm font-bold text-red-900">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div ref={rombonganBoxRef} className="relative">
            <label htmlFor="namaRombongan" className="block text-sm font-extrabold text-slate-950">
              Nama Rombongan (Kepala Rombong)
            </label>
            <input
              id="namaRombongan"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={shouldShowSuggestions}
              aria-controls="rombongan-suggestion-list"
              autoComplete="off"
              required
              maxLength={FIELD_LIMITS.namaRombonganMax}
              value={namaRombongan}
              onFocus={() => setSuggestionsOpen(true)}
              onChange={(e) => {
                setNamaRombongan(e.target.value);
                setSuggestionsOpen(true);
                setHighlightedIndex(-1);
              }}
              onKeyDown={handleRombonganKeyDown}
              placeholder="Ketik nama kepala rombong..."
              className={`mt-1.5 w-full min-h-[54px] rounded-xl border-2 border-slate-900 bg-white px-4 py-3 text-base font-extrabold placeholder:font-semibold placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none ${
                isUnregisteredNewRombongan
                  ? UNREGISTERED_ROMBONGAN_TEXT_CLASS
                  : 'text-slate-950'
              }`}
            />

            {shouldShowSuggestions && (
              <div
                id="rombongan-suggestion-list"
                role="listbox"
                aria-label="Saran Nama Kepala Rombong"
                className="absolute left-0 right-0 z-40 mt-1.5 max-h-60 overflow-y-auto rounded-2xl border-2 border-slate-900 bg-white p-1.5 shadow-xl"
              >
                <div className="px-2.5 py-1 text-[11px] font-extrabold text-slate-600 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-emerald-800" />
                    <span>
                      {hasTypedRombongan
                        ? `Saran Kepala Rombong (${rombonganSuggestions.length})`
                        : `Daftar Kepala Rombong (${rombonganSuggestions.length})`}
                    </span>
                  </span>
                </div>
                {rombonganSuggestions.map((option, idx) => {
                  const isExact =
                    option.toLowerCase() === namaRombongan.trim().toLowerCase();
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={option}
                      type="button"
                      role="option"
                      aria-selected={isExact}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectSuggestion(option);
                      }}
                      className={`w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold cursor-pointer transition-colors ${
                        isHighlighted || isExact
                          ? 'bg-emerald-100 text-emerald-950'
                          : 'text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <span>{renderHighlightedMatch(option, namaRombongan)}</span>
                      {isExact && <Check className="h-4 w-4 text-emerald-800 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {isUnregisteredNewRombongan ? (
              <p className="mt-1.5 text-xs font-extrabold text-sky-700">
                Rombongan baru (belum terdaftar di daftar) — ditandai warna biru muda bergaris bawah.
              </p>
            ) : (
              <p className="mt-1.5 text-xs font-semibold text-slate-600">
                Ketik untuk memilih saran kepala rombong, atau isi manual jika rombongan baru.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="vendor" className="block text-sm font-extrabold text-slate-950">
              Nama Vendor
            </label>
            <select
              id="vendor"
              required
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              className="mt-1.5 w-full min-h-[54px] rounded-xl border-2 border-slate-900 bg-white px-4 py-3 text-base font-bold text-slate-950 focus:border-emerald-700 focus:outline-none cursor-pointer"
            >
              <option value="">-- Pilih Nama Vendor --</option>
              {VENDOR_OPTIONS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {vendor &&
                !VENDOR_OPTIONS.some((opt) => opt === vendor) && (
                  <option value={vendor}>{vendor}</option>
                )}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div ref={petakBoxRef} className="relative">
            <label htmlFor="nomorPetak" className="block text-sm font-extrabold text-slate-950">
              Nomor Petak
            </label>
            <input
              id="nomorPetak"
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={shouldShowPetakSuggestions}
              aria-controls="petak-suggestion-list"
              autoComplete="off"
              required
              maxLength={FIELD_LIMITS.nomorPetakMax}
              value={nomorPetak}
              onFocus={() => setPetakSuggestionsOpen(true)}
              onChange={(e) => {
                setNomorPetak(e.target.value.toUpperCase());
                setPetakSuggestionsOpen(true);
                setPetakHighlightedIndex(-1);
              }}
              onKeyDown={handlePetakKeyDown}
              placeholder="Ketik angka atau huruf petak (misal: 33 TU 40)..."
              className={`mt-1.5 w-full min-h-[54px] rounded-xl border-2 border-slate-900 bg-white px-4 py-3 font-mono-tabular text-base font-extrabold placeholder:font-semibold placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none ${
                isUnregisteredNewPetak
                  ? UNREGISTERED_PETAK_TEXT_CLASS
                  : 'text-slate-950'
              }`}
            />

            {shouldShowPetakSuggestions && (
              <div
                id="petak-suggestion-list"
                role="listbox"
                aria-label="Saran Nomor Petak"
                className="absolute left-0 right-0 z-40 mt-1.5 max-h-60 overflow-y-auto rounded-2xl border-2 border-slate-900 bg-white p-1.5 shadow-xl"
              >
                <div className="px-2.5 py-1 text-[11px] font-extrabold text-slate-600 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-emerald-800" />
                    <span>
                      {hasTypedPetak
                        ? `Saran Petak (${petakMatchResult.totalMatches})`
                        : `Daftar Petak (${petakMatchResult.totalMatches})`}
                    </span>
                  </span>
                  {petakMatchResult.totalMatches > petakMatchResult.visibleOptions.length && (
                    <span className="text-[10px] font-bold text-slate-500">
                      Menampilkan {petakMatchResult.visibleOptions.length} teratas
                    </span>
                  )}
                </div>
                {petakMatchResult.visibleOptions.map((option, idx) => {
                  const isExact = option.toLowerCase() === normalizedPetakInput;
                  const isHighlighted = idx === petakHighlightedIndex;
                  return (
                    <button
                      key={option}
                      type="button"
                      role="option"
                      aria-selected={isExact}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectPetakSuggestion(option);
                      }}
                      className={`w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left font-mono-tabular text-sm font-bold cursor-pointer transition-colors ${
                        isHighlighted || isExact
                          ? 'bg-emerald-100 text-emerald-950'
                          : 'text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <span>{renderHighlightedMatch(option, nomorPetak)}</span>
                      {isExact && <Check className="h-4 w-4 text-emerald-800 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {isUnregisteredNewPetak ? (
              <p className="mt-1.5 text-xs font-extrabold text-sky-700">
                Nomor petak baru (belum terdaftar di daftar) — ditandai warna biru muda bergaris bawah.
              </p>
            ) : (
              <p className="mt-1.5 text-xs font-semibold text-slate-600">
                Ketik huruf atau angka untuk memilih saran nomor petak, atau isi manual jika petak baru.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="kodeAncakan" className="block text-sm font-extrabold text-slate-950">
              Kode Ancakan
            </label>
            <input
              id="kodeAncakan"
              type="text"
              required
              maxLength={FIELD_LIMITS.kodeAncakanMax}
              value={kodeAncakan}
              onChange={(e) => setKodeAncakan(e.target.value.toUpperCase())}
              placeholder="Contoh: Ancakan ke-1, ke-2, dst."
              className="mt-1.5 w-full min-h-[54px] rounded-xl border-2 border-slate-900 bg-white px-4 py-3 font-mono-tabular text-base font-bold text-slate-950 placeholder:font-sans placeholder:text-sm placeholder:font-semibold placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
            />
            <p className="mt-1.5 text-xs font-semibold text-slate-600">
              Keterangan contoh: isi ancakan ke-1, ke-2, atau seterusnya sesuai pembagian tebangan.
            </p>
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="tanggalMulai" className="block text-sm font-extrabold text-slate-950">
              Tanggal &amp; Jam Mulai Tebang
            </label>
            <button
              type="button"
              onClick={() => setTanggalMulai(getDefaultDateTimeLocal(0))}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-900 bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-slate-200 cursor-pointer"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              <span>Setel Waktu Sekarang</span>
            </button>
          </div>
          <input
            id="tanggalMulai"
            type="datetime-local"
            required
            value={tanggalMulai.slice(0, 16)}
            onChange={(e) => setTanggalMulai(e.target.value)}
            className="mt-1.5 w-full min-h-[54px] rounded-xl border-2 border-slate-900 bg-white px-4 py-3 font-mono-tabular text-base font-bold text-slate-950 focus:border-emerald-700 focus:outline-none"
          />
          <p className="mt-1.5 text-xs font-semibold text-slate-600">
            Peringatan Petak: Hari ke-1 &amp; ke-2 (hijau), Hari ke-3 (kuning), &gt; 3 hari (merah). Peringatan Rombongan (&lt; 36 jam): &lt; 30 jam (hijau), 30–36 jam (kuning), &gt; 36 jam (merah).
          </p>
        </div>

        {mode === 'edit' && isAdmin && (
          <div>
            <label htmlFor="statusProgram" className="block text-sm font-extrabold text-slate-950">
              Status Pengerjaan (Admin)
            </label>
            <select
              id="statusProgram"
              value={status}
              onChange={(e) => setStatus(e.target.value as ProgramStatus)}
              className="mt-1.5 w-full min-h-[54px] rounded-xl border-2 border-slate-900 bg-white px-4 py-3 text-base font-bold text-slate-950 focus:border-emerald-700 focus:outline-none"
            >
              <option value="berjalan">Berjalan (Aktif)</option>
              <option value="selesai">Selesai</option>
            </select>
          </div>
        )}

        <div>
          <label htmlFor="catatan" className="block text-sm font-extrabold text-slate-950">
            Catatan Lapangan (Opsional)
          </label>
          <textarea
            id="catatan"
            rows={2}
            maxLength={FIELD_LIMITS.catatanMax}
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Contoh: Kondisi jalan blok agak licin, target selesai sore."
            className="mt-1.5 w-full rounded-xl border-2 border-slate-900 bg-white px-4 py-3 text-base font-semibold text-slate-950 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
          />
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-3">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="sm:w-1/3 min-h-[56px] rounded-2xl border-2 border-slate-900 bg-white px-6 py-3.5 text-base font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
            >
              Batal
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 min-h-[56px] inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-6 py-3.5 text-base font-extrabold text-white shadow-sm hover:bg-emerald-800 disabled:bg-slate-400 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Save className="h-5 w-5" />
            <span>
              {submitting
                ? 'Menyimpan...'
                : mode === 'create'
                ? 'Simpan Program Tebang'
                : 'Simpan Perubahan'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
