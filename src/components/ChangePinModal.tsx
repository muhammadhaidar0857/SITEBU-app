import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  X,
} from 'lucide-react';

interface ChangePinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitPin: (newPin: string) => Promise<void>;
  onRequireReauthSignOut: () => Promise<void>;
  isOnline: boolean;
  userName: string;
}

export const ChangePinModal: React.FC<ChangePinModalProps> = ({
  isOpen,
  onClose,
  onSubmitPin,
  onRequireReauthSignOut,
  isOnline,
  userName,
}) => {
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requiresRecentLogin, setRequiresRecentLogin] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setNewPin('');
      setConfirmPin('');
      setShowNewPin(false);
      setShowConfirmPin(false);
      setSubmitting(false);
      setError(null);
      setRequiresRecentLogin(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleNewPinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewPin(e.target.value.replace(/\D/g, ''));
    if (error) setError(null);
  };

  const handleConfirmPinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setConfirmPin(e.target.value.replace(/\D/g, ''));
    if (error) setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRequiresRecentLogin(false);

    if (!/^\d{6,}$/.test(newPin)) {
      setError('PIN baru harus terdiri dari minimal 6 digit angka.');
      return;
    }

    if (newPin !== confirmPin) {
      setError('Konfirmasi PIN baru tidak cocok dengan PIN baru.');
      return;
    }

    if (!isOnline) {
      setError('Pengubahan PIN membutuhkan koneksi internet aktif.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitPin(newPin);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg = err instanceof Error ? err.message : String(err);

      if (
        code === 'auth/requires-recent-login' ||
        msg.includes('auth/requires-recent-login')
      ) {
        setRequiresRecentLogin(true);
        setError(
          'Demi keamanan, Anda diminta keluar dan login ulang terlebih dahulu sebelum mengubah PIN.'
        );
      } else if (
        code === 'auth/weak-password' ||
        msg.includes('auth/weak-password')
      ) {
        setError('PIN terlalu lemah. Gunakan minimal 6 digit angka yang lebih aman.');
      } else if (
        code === 'auth/network-request-failed' ||
        msg.includes('auth/network-request-failed')
      ) {
        setError('Gagal terhubung ke server autentikasi. Pastikan koneksi internet tersedia.');
      } else {
        setError('Gagal memperbarui PIN. Silakan coba lagi atau login ulang.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-pin-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border-2 border-slate-900 bg-white p-5 sm:p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-slate-900 bg-emerald-50 text-emerald-900">
              <KeyRound className="h-5 w-5" />
            </span>
            <div>
              <h3
                id="change-pin-title"
                className="text-lg sm:text-xl font-extrabold text-slate-950"
              >
                Ubah PIN
              </h3>
              <p className="text-xs font-semibold text-slate-600">
                Akun: <span className="font-extrabold text-slate-900">{userName}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup modal Ubah PIN"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="new-pin"
              className="block text-sm font-extrabold text-slate-950"
            >
              PIN Baru (minimal 6 digit)
            </label>
            <div className="mt-1.5 relative">
              <input
                id="new-pin"
                type={showNewPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="new-password"
                required
                minLength={6}
                pattern="\d{6,}"
                value={newPin}
                onChange={handleNewPinChange}
                placeholder="Minimal 6 digit angka"
                className="w-full min-h-[50px] rounded-xl border-2 border-slate-900 bg-white pl-4 pr-12 py-2.5 font-mono-tabular text-base font-extrabold tracking-widest text-slate-950 placeholder:tracking-normal placeholder:font-sans placeholder:font-medium placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowNewPin((v) => !v)}
                aria-label={showNewPin ? 'Sembunyikan PIN baru' : 'Lihat PIN baru'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {showNewPin ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="confirm-pin"
              className="block text-sm font-extrabold text-slate-950"
            >
              Konfirmasi PIN Baru
            </label>
            <div className="mt-1.5 relative">
              <input
                id="confirm-pin"
                type={showConfirmPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="new-password"
                required
                minLength={6}
                pattern="\d{6,}"
                value={confirmPin}
                onChange={handleConfirmPinChange}
                placeholder="Ulangi PIN baru"
                className="w-full min-h-[50px] rounded-xl border-2 border-slate-900 bg-white pl-4 pr-12 py-2.5 font-mono-tabular text-base font-extrabold tracking-widest text-slate-950 placeholder:tracking-normal placeholder:font-sans placeholder:font-medium placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPin((v) => !v)}
                aria-label={
                  showConfirmPin ? 'Sembunyikan konfirmasi PIN' : 'Lihat konfirmasi PIN'
                }
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {showConfirmPin ? (
                  <EyeOff className="h-5 w-5" />
                ) : (
                  <Eye className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className={`rounded-xl border-2 p-3.5 text-xs sm:text-sm font-bold space-y-2.5 ${
                requiresRecentLogin
                  ? 'border-amber-800 bg-amber-100 text-amber-950'
                  : 'border-red-700 bg-red-50 text-red-900'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {requiresRecentLogin && (
                <button
                  type="button"
                  onClick={onRequireReauthSignOut}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border-2 border-slate-900 bg-white px-3 py-2 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Keluar &amp; Login Ulang Sekarang</span>
                </button>
              )}
            </div>
          )}

          <div className="pt-1 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[48px] rounded-xl border-2 border-slate-900 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || !isOnline}
              className="min-h-[48px] rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-800 disabled:bg-slate-400 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Simpan PIN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
