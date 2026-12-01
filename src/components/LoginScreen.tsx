import React, { useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { SitebuLogo } from './SitebuLogo';

interface LoginScreenProps {
  onSignIn: (authEmail: string, pin: string) => Promise<void>;
  isOnline: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onSignIn, isOnline }) => {
  const [nip, setNip] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleNipChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/\s+/g, '');
    setNip(cleaned);
  };

  const handlePinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D/g, '');
    setPin(digitsOnly);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanNip = nip.trim().replace(/@kebun\.local$/i, '');
    if (!cleanNip) {
      setError('Nomor Induk Pekerja (NIP) wajib diisi.');
      return;
    }
    if (!/^\d{6,}$/.test(pin)) {
      setError('PIN harus terdiri dari minimal 6 digit angka.');
      return;
    }

    const internalEmail = `${cleanNip}@kebun.local`;

    setLoading(true);
    try {
      await onSignIn(internalEmail, pin);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('auth/invalid-credential') ||
        msg.includes('auth/user-not-found') ||
        msg.includes('auth/wrong-password') ||
        msg.includes('auth/invalid-email')
      ) {
        setError('NIP atau PIN 6 digit tidak sesuai. Periksa kembali data Anda.');
      } else if (msg.includes('auth/too-many-requests')) {
        setError('Terlalu banyak percobaan gagal. Tunggu beberapa saat lalu coba lagi.');
      } else if (msg.includes('auth/network-request-failed')) {
        setError('Gagal terhubung ke server autentikasi. Pastikan sinyal internet tersedia.');
      } else {
        setError('Gagal masuk ke sistem. Pastikan NIP dan PIN sudah terdaftar di Firebase.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950 flex flex-col justify-between px-4 py-4 sm:px-8 sm:py-6">
      {/* Baris utilitas ringkas kanan atas */}
      <div className="mx-auto w-full max-w-5xl flex items-center justify-end gap-3">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap ${
            isOnline ? 'text-emerald-800' : 'text-amber-800'
          }`}
        >
          {isOnline ? (
            <>
              <Wifi className="h-3.5 w-3.5 shrink-0" />
              <span>Online</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>Offline</span>
            </>
          )}
        </span>
        <PWAInstallButton />
      </div>

      {/* Bagian Atas + Tengah: Header Ringkas & Formulir Login */}
      <main className="mx-auto my-3 sm:my-6 w-full max-w-lg flex flex-col items-center">
        <header className="w-full text-center flex flex-col items-center">
          <SitebuLogo className="h-11 sm:h-12 w-auto" />
          <h1 className="mt-2 text-lg sm:text-2xl font-extrabold tracking-tight text-slate-950 [text-wrap:balance]">
            Sistem Informasi Tebang Tebu
          </h1>
          <p className="mt-1 text-sm sm:text-base font-extrabold tracking-wide text-emerald-800">
            Tebang Tepat, Angkut Cepat
          </p>
        </header>

        <section
          aria-labelledby="login-heading"
          className="mt-4 sm:mt-6 w-full rounded-2xl sm:rounded-3xl border-2 border-slate-900 bg-white p-5 sm:p-8 shadow-sm"
        >
          <div className="flex items-center gap-2 text-emerald-900">
            <ShieldCheck className="h-5 w-5 shrink-0" />
            <h2 id="login-heading" className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-950">
              Login Pekerja Kebun
            </h2>
          </div>

          <form onSubmit={handleLogin} className="mt-4 sm:mt-5 space-y-4">
            <div>
              <label htmlFor="nip" className="block text-sm font-extrabold text-slate-950">
                Nomor Induk Pekerja (NIP)
              </label>
              <div className="mt-1.5 relative">
                <UserCheck className="h-5 w-5 text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="nip"
                  type="text"
                  inputMode="numeric"
                  autoComplete="username"
                  required
                  value={nip}
                  onChange={handleNipChange}
                  placeholder="Contoh: 10245"
                  className="w-full min-h-[52px] rounded-xl border-2 border-slate-900 bg-white pl-11 pr-4 py-3 font-mono-tabular text-base font-bold text-slate-950 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="pin" className="block text-sm font-extrabold text-slate-950">
                PIN (minimal 6 digit)
              </label>
              <div className="mt-1.5 relative">
                <KeyRound className="h-5 w-5 text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="current-password"
                  required
                  minLength={6}
                  pattern="\d{6,}"
                  value={pin}
                  onChange={handlePinChange}
                  placeholder="••••••"
                  className="w-full min-h-[52px] rounded-xl border-2 border-slate-900 bg-white pl-11 pr-12 py-3 font-mono-tabular text-lg font-extrabold tracking-widest text-slate-950 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? 'Sembunyikan PIN' : 'Lihat PIN'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {showPin ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border-2 border-red-700 bg-red-50 p-3 text-sm font-bold text-red-900">
                <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {!isOnline && (
              <div className="flex items-start gap-2.5 rounded-xl border-2 border-amber-700 bg-amber-50 p-3 text-xs sm:text-sm font-bold text-amber-950">
                <WifiOff className="h-5 w-5 shrink-0 mt-0.5" />
                <span>
                  Perangkat sedang offline. Login pertama kali memerlukan sinyal internet.
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !isOnline}
              className="w-full min-h-[56px] rounded-2xl bg-emerald-700 px-6 py-3.5 text-base font-extrabold text-white shadow-sm hover:bg-emerald-800 disabled:bg-slate-400 disabled:cursor-not-allowed active:scale-[0.98] transition-all cursor-pointer"
            >
              {loading ? 'Memeriksa NIP & PIN...' : 'Masuk'}
            </button>
          </form>
        </section>
      </main>

      {/* Bagian Paling Bawah (Footer) */}
      <footer className="mx-auto w-full max-w-5xl pt-2 text-center text-xs font-medium text-slate-600">
        Dikembangkan oleh Muhammad Haidar
      </footer>
    </div>
  );
};
