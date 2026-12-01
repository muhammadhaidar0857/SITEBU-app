import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  User,
} from 'firebase/auth';
import { AlertTriangle, BarChart3, BellRing, CheckCircle2, ClipboardCheck, CloudOff, Copy, Grid, LocateFixed, MapPinned, Plus, RotateCw, Search, Shield, WifiOff, X } from 'lucide-react';
import { motion, MotionConfig } from 'motion/react';
import { AdminPanel } from './components/AdminPanel';
import { ChangePinModal } from './components/ChangePinModal';
import { DeadlineBanner } from './components/DeadlineBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportReportSection } from './components/ExportReportSection';
import { AppTab, HeaderBar } from './components/HeaderBar';
import { LoginScreen } from './components/LoginScreen';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PetakMapView } from './components/PetakMapView';
import {
  FocusedPetakRequest,
  PetakFilterTab,
  PetakMonitoringView,
} from './components/PetakMonitoringView';
import { ProgramFormView } from './components/ProgramFormView';
import { PullToRefresh } from './components/PullToRefresh';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RekapitulasiKinerjaSection } from './components/RekapitulasiKinerjaSection';
import { StatusStatsChart } from './components/StatusStatsChart';
import { VendorStatsSection } from './components/VendorStatsSection';
import { useAppGps } from './hooks/useAppGps';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { auth, MONITORING_TEBANG_RULES_SNIPPET } from './lib/firebase';
import {
  completeHarvestProgram,
  createHarvestProgram,
  deleteHarvestProgram,
  ensureUserProfile,
  refreshHarvestProgramsFromServer,
  setLateWriteErrorListener,
  subscribeAllUsers,
  subscribeCurrentUserProfile,
  subscribeHarvestPrograms,
  updateHarvestProgram,
  updateUserRole,
} from './services/harvestService';
import {
  consumeInitialPetakFromUrl,
  getNotificationPermission,
  NotificationPermState,
  requestNotificationPermission,
  subscribeSwOpenPetak,
  syncProgramsAndCheckOverdue36h,
  triggerOverdue36hCheck,
} from './services/swNotificationService';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  calculateDeadlineInfo,
  DeadlineStage,
  HarvestProgram,
  ProgramStatus,
  UserProfile,
  UserRole,
} from './types/harvest';

function MainApp() {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const appGps = useAppGps(Boolean(firebaseUser));
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [simulatedRole, setSimulatedRole] = useState<UserRole | null>(null);

  const [programs, setPrograms] = useState<HarvestProgram[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [copiedRules, setCopiedRules] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [dashboardView, setDashboardView] = useState<'monitoring' | 'peta' | 'stats' | 'rekap'>('monitoring');
  const [filterTab, setFilterTab] = useState<PetakFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingProgram, setEditingProgram] = useState<HarvestProgram | null>(null);
  const [deletingProgram, setDeletingProgram] = useState<HarvestProgram | null>(null);
  const [deletingSubmitting, setDeletingSubmitting] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);
  const [isChangePinOpen, setIsChangePinOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<{
    text: string;
    tone: 'success' | 'offline' | 'error';
  } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [notifPermission, setNotifPermission] = useState<NotificationPermState>(() =>
    getNotificationPermission()
  );
  const [focusedPetakRequest, setFocusedPetakRequest] =
    useState<FocusedPetakRequest | null>(() => {
      const initialPetak = consumeInitialPetakFromUrl();
      return initialPetak ? { nomorPetak: initialPetak, nonce: Date.now() } : null;
    });
  const [focusedMapPetak, setFocusedMapPetak] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  const prevPendingRef = useRef(0);

  const navigateToPetak = useCallback((nomorPetak: string, vendorName?: string) => {
    const cleanPetak = nomorPetak.trim().toUpperCase();
    if (!cleanPetak) return;
    setActiveTab('dashboard');
    setDashboardView('monitoring');
    setSearchQuery('');
    setFocusedPetakRequest({
      nomorPetak: cleanPetak,
      vendorName,
      nonce: Date.now(),
    });
  }, []);

  const handleFocusedPetakHandled = useCallback(() => {
    setFocusedPetakRequest(null);
  }, []);

  const navigateToPetakMap = useCallback((nomorPetak: string) => {
    const cleanPetak = nomorPetak.trim().toUpperCase();
    if (!cleanPetak) return;
    setActiveTab('dashboard');
    setDashboardView('peta');
    setFocusedMapPetak(cleanPetak);
  }, []);

  const handleFocusedMapHandled = useCallback(() => {
    setFocusedMapPetak(null);
  }, []);

  // Perbarui jam setiap 30 detik agar transisi Hari 1 -> 2 -> 3 -> Overdue akurat secara real-time
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Dengarkan klik notifikasi Service Worker ketika aplikasi sedang terbuka / di latar belakang
  useEffect(() => {
    return subscribeSwOpenPetak((nomorPetak) => {
      navigateToPetak(nomorPetak);
    });
  }, [navigateToPetak]);

  // Dengarkan peringatan kuota Google Maps Platform secara global
  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  // Pantau status login Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const profile = await ensureUserProfile(user);
          setUserProfile(profile);
        } catch {
          const isBootstrap =
            user.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
          const fallbackName =
            user.displayName ||
            (user.email?.endsWith('@kebun.local')
              ? `Pekerja ${user.email.replace('@kebun.local', '')}`
              : user.email?.split('@')[0]) ||
            'Pekerja Kebun';
          setUserProfile({
            uid: user.uid,
            nama: fallbackName,
            displayName: fallbackName,
            email: user.email || '',
            role: isBootstrap ? 'admin' : 'staff',
          });
        }
      } else {
        setUserProfile(null);
        setPrograms([]);
        setAllUsers([]);
        setSimulatedRole(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const actualRole: UserRole = useMemo(() => {
    if (!firebaseUser) return 'staff';
    if (
      firebaseUser.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase() &&
      firebaseUser.emailVerified
    ) {
      return 'admin';
    }
    return userProfile?.role || 'staff';
  }, [firebaseUser, userProfile]);

  const effectiveRole: UserRole =
    actualRole === 'admin' && simulatedRole ? simulatedRole : actualRole;

  // Pastikan activeTab & dashboardView selalu sesuai hak akses saat ganti role
  useEffect(() => {
    if (effectiveRole === 'staff' && activeTab !== 'dashboard' && activeTab !== 'report') {
      setActiveTab('dashboard');
    } else if (
      (effectiveRole === 'pengawas' || effectiveRole === 'mandor') &&
      activeTab !== 'dashboard' &&
      activeTab !== 'input'
    ) {
      setActiveTab('dashboard');
    }

    if (
      effectiveRole !== 'staff' &&
      effectiveRole !== 'admin' &&
      (dashboardView === 'stats' || dashboardView === 'rekap')
    ) {
      setDashboardView('monitoring');
    }

    if (effectiveRole !== 'staff' && effectiveRole !== 'admin') {
      setIsChangePinOpen(false);
    }
  }, [effectiveRole, activeTab, dashboardView]);

  // Berlangganan profil pengguna (mendukung UID, ID NIP, maupun dokumen Auto-ID dari Start collection)
  const targetUserDocId = userProfile?.docId || firebaseUser?.uid || null;
  useEffect(() => {
    if (!authReady || !firebaseUser || !targetUserDocId) {
      return;
    }

    const unsubProfile = subscribeCurrentUserProfile(
      targetUserDocId,
      firebaseUser.uid,
      (prof) => {
        if (prof) setUserProfile(prof);
      },
      firebaseUser.email,
      () => {
        // Jika profil gagal dibaca karena aturan Firestore, tetap lanjutkan dengan fallback lokal
      }
    );

    return () => {
      unsubProfile();
    };
  }, [authReady, firebaseUser, targetUserDocId]);

  // Berlangganan data program tebang & daftar user (dengan includeMetadataChanges untuk offline sync)
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      return;
    }

    setDataLoading(true);
    setFirestoreError(null);

    let active = true;
    if (retryTick > 0) {
      ensureUserProfile(firebaseUser)
        .then((prof) => {
          if (active) setUserProfile(prof);
        })
        .catch(() => {
          // Pertahankan profil aktif jika sinkronisasi ulang gagal
        });
    }

    setLateWriteErrorListener((errMsg) => {
      if (errMsg.includes('Missing or insufficient permissions')) {
        setFirestoreError(errMsg);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });

    const unsubPrograms = subscribeHarvestPrograms(
      (items) => {
        setPrograms(items);
        setFirestoreError((prev) =>
          prev && !prev.includes('"operationType":"list"') ? prev : null
        );
        setDataLoading(false);
      },
      (err) => {
        setDataLoading(false);
        setFirestoreError(err.message);
      }
    );

    let unsubUsers: (() => void) | null = null;
    if (actualRole === 'admin' || actualRole === 'staff') {
      unsubUsers = subscribeAllUsers(
        (users) => {
          setAllUsers(users);
        },
        () => {
          // Jika list users dibatasi oleh aturan Firestore eksternal, gunakan daftar kosong tanpa crash
          setAllUsers([]);
        }
      );
    }

    return () => {
      active = false;
      setLateWriteErrorListener(null);
      unsubPrograms();
      if (unsubUsers) unsubUsers();
    };
  }, [authReady, firebaseUser, actualRole, retryTick]);

  const pendingCount = useMemo(
    () => programs.filter((p) => p.hasPendingWrites).length,
    [programs]
  );

  // Beri notifikasi otomatis ketika item offline selesai disinkronkan saat internet kembali
  useEffect(() => {
    if (prevPendingRef.current > 0 && pendingCount === 0 && isOnline) {
      showToast('Semua data offline berhasil tersinkronisasi ke server.', 'success');
    }
    prevPendingRef.current = pendingCount;
  }, [pendingCount, isOnline]);

  const showToast = (text: string, tone: 'success' | 'offline' | 'error') => {
    setToastMessage({ text, tone });
    window.setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  // Sinkronkan data program ke Service Worker & IndexedDB untuk peringatan lokal > 36 jam
  useEffect(() => {
    if (!firebaseUser || dataLoading) return;
    void syncProgramsAndCheckOverdue36h(programs, false);
  }, [firebaseUser, dataLoading, programs]);

  // Pengecekan berkala lewat Service Worker setiap 60 detik & saat aplikasi aktif kembali
  useEffect(() => {
    if (!firebaseUser || notifPermission !== 'granted') return;

    const timer = window.setInterval(() => {
      void triggerOverdue36hCheck();
    }, 60_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void triggerOverdue36hCheck();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [firebaseUser, notifPermission]);

  const handleEnableNotifications = async () => {
    const perm = await requestNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      await syncProgramsAndCheckOverdue36h(programs, true);
      showToast(
        'Notifikasi peringatan > 36 jam aktif di perangkat ini.',
        'success'
      );
    } else if (perm === 'denied') {
      showToast(
        'Izin notifikasi diblokir. Aktifkan izin Notifikasi untuk situs ini di pengaturan browser HP.',
        'error'
      );
    }
  };

  const enrichedPrograms = useMemo(() => {
    return programs.map((program) => {
      const deadline = calculateDeadlineInfo(program.tanggalMulai, program.status, now);
      return {
        program,
        stage: deadline.stage as DeadlineStage,
        hariKe: deadline.hariKe,
      };
    });
  }, [programs, now]);

  const handleSignIn = async (authEmail: string, pin: string) => {
    await signInWithEmailAndPassword(auth, authEmail, pin);
  };

  const handleSignOut = async () => {
    setIsChangePinOpen(false);
    await signOut(auth);
  };

  const handleUpdatePin = async (newPin: string) => {
    if (!auth.currentUser) {
      throw new Error('Sesi login tidak ditemukan. Silakan login ulang.');
    }
    await updatePassword(auth.currentUser, newPin);
    setIsChangePinOpen(false);
    showToast(
      'PIN baru berhasil disimpan. Gunakan PIN baru saat login berikutnya.',
      'success'
    );
  };

  const handleDashboardRefresh = useCallback(async () => {
    setNow(new Date());

    if (!isOnline) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      showToast(
        'Perangkat sedang offline. Menampilkan data lokal tersimpan.',
        'offline'
      );
      return;
    }

    try {
      const freshItems = await refreshHarvestProgramsFromServer(8000);
      setPrograms((prev) => {
        const pendingItems = prev.filter((item) => item.hasPendingWrites);
        if (pendingItems.length === 0) {
          return freshItems;
        }
        const pendingMap = new Map(pendingItems.map((item) => [item.id, item]));
        const merged = freshItems.map((item) => pendingMap.get(item.id) ?? item);
        pendingItems.forEach((item) => {
          if (!freshItems.some((f) => f.id === item.id)) {
            merged.unshift(item);
          }
        });
        return merged;
      });
      setFirestoreError(null);
      setRetryTick((t) => t + 1);
      showToast('Data berhasil diperbarui dari server.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        setFirestoreError(msg);
        showToast(
          'Gagal memuat ulang: izin baca ditolak Firestore Rules.',
          'error'
        );
      } else {
        setRetryTick((t) => t + 1);
        showToast(
          'Koneksi tidak stabil, belum dapat menjangkau server. Menampilkan data lokal.',
          'offline'
        );
      }
    }
  }, [isOnline]);

  const resolvedWorkerName =
    userProfile?.nama ||
    userProfile?.displayName ||
    firebaseUser?.displayName ||
    (firebaseUser?.email?.endsWith('@kebun.local')
      ? `Pekerja ${firebaseUser.email.replace('@kebun.local', '')}`
      : firebaseUser?.email?.split('@')[0]) ||
    'Pengawas';

  const handleCreateProgram = async (values: {
    namaRombongan: string;
    vendor: string;
    nomorPetak: string;
    kodeAncakan: string;
    tanggalMulai: string;
    catatan?: string;
  }) => {
    if (!firebaseUser) return;
    const res = await createHarvestProgram(values, {
      uid: firebaseUser.uid,
      displayName: resolvedWorkerName,
    });
    setActiveTab('dashboard');
    setFilterTab('all');
    if (res.queuedOffline) {
      showToast(
        'Disimpan secara lokal (Menunggu Sinyal). Akan sinkron otomatis saat internet kembali.',
        'offline'
      );
    } else {
      showToast('Program tebang berhasil ditambahkan.', 'success');
    }
  };

  const handleCompleteProgram = async (program: HarvestProgram) => {
    if (!firebaseUser) return;
    const res = await completeHarvestProgram(program.id, {
      uid: firebaseUser.uid,
      displayName: resolvedWorkerName,
    });
    if (res.queuedOffline) {
      showToast(
        'Penyelesaian dicatat lokal (Menunggu Sinyal). Akan sinkron otomatis saat online.',
        'offline'
      );
    } else {
      showToast(`Petak ${program.nomorPetak} / ${program.kodeAncakan} ditandai selesai.`, 'success');
    }
  };

  const handleUpdateProgram = async (values: {
    namaRombongan: string;
    vendor: string;
    nomorPetak: string;
    kodeAncakan: string;
    tanggalMulai: string;
    catatan?: string;
    status?: ProgramStatus;
  }) => {
    if (!firebaseUser || !editingProgram) return;
    const res = await updateHarvestProgram(editingProgram.id, values, {
      uid: firebaseUser.uid,
      displayName: resolvedWorkerName,
    });
    setEditingProgram(null);
    if (res.queuedOffline) {
      showToast('Perubahan disimpan lokal (Menunggu Sinyal).', 'offline');
    } else {
      showToast('Data program tebang berhasil diperbarui.', 'success');
    }
  };

  const handleDeleteProgram = async (program: HarvestProgram) => {
    if (actualRole !== 'admin' || effectiveRole !== 'admin') {
      return;
    }
    try {
      const res = await deleteHarvestProgram(program.id);
      setFirestoreError((prev) =>
        prev && prev.includes('"operationType":"delete"') ? null : prev
      );
      if (res.queuedOffline) {
        showToast('Penghapusan antre lokal (Menunggu Sinyal).', 'offline');
      } else {
        showToast(`Program ${program.nomorPetak} berhasil dihapus.`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        setFirestoreError(msg);
        showToast(
          'Gagal menghapus: Izin delete ditolak Firestore Rules. Periksa aturan di banner Dashboard.',
          'error'
        );
      } else {
        showToast('Gagal menghapus program tebang. Silakan coba lagi.', 'error');
      }
      throw err;
    }
  };

  const handleConfirmCardDelete = async () => {
    if (!deletingProgram || actualRole !== 'admin' || effectiveRole !== 'admin') return;
    setDeletingSubmitting(true);
    setDeleteModalError(null);
    try {
      await handleDeleteProgram(deletingProgram);
      setDeletingProgram(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        setDeletingProgram(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setDeleteModalError('Gagal menghapus program tebang. Coba lagi.');
      }
    } finally {
      setDeletingSubmitting(false);
    }
  };

  const handleUpdateUserRole = async (uid: string, role: UserRole) => {
    try {
      await updateUserRole(uid, role);
      showToast(`Role pengguna berhasil diubah menjadi ${role.toUpperCase()}.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        setFirestoreError(msg);
        showToast('Gagal mengubah role: izin update ditolak Firestore Rules.', 'error');
      } else {
        showToast('Gagal mengubah role pengguna.', 'error');
      }
      throw err;
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="mx-auto h-10 w-10 rounded-xl border-4 border-emerald-700 border-t-transparent animate-spin" />
          <p className="text-sm font-bold text-slate-800">Memuat SITEBU...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginScreen onSignIn={handleSignIn} isOnline={isOnline} />;
  }

  const displayName = resolvedWorkerName;
  const canInput =
    effectiveRole === 'pengawas' ||
    effectiveRole === 'mandor' ||
    effectiveRole === 'admin';
  const canAccessStatsAndRekap =
    effectiveRole === 'staff' || effectiveRole === 'admin';
  const canChangePin =
    effectiveRole === 'staff' || effectiveRole === 'admin';
  const activeDashboardView: 'monitoring' | 'peta' | 'stats' | 'rekap' =
    canAccessStatsAndRekap || dashboardView === 'peta' ? dashboardView : 'monitoring';

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-slate-50 text-slate-950 pb-24 md:pb-12 print:bg-white print:pb-0">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm print:hidden">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <div className="print:hidden">
        <HeaderBar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          effectiveRole={effectiveRole}
          isOnline={isOnline}
          pendingCount={pendingCount}
          userName={displayName}
          canChangePin={canChangePin}
          onOpenChangePin={() => setIsChangePinOpen(true)}
          onSignOut={handleSignOut}
        />
      </div>

      {/* Toast notifikasi sinkronisasi & aksi */}
      {toastMessage && (
        <div className="fixed top-20 right-4 left-4 sm:left-auto sm:max-w-md z-50">
          <div
            role="status"
            className={`flex items-center gap-3 rounded-2xl border-2 p-4 shadow-lg text-sm font-extrabold ${
              toastMessage.tone === 'offline'
                ? 'border-amber-900 bg-amber-200 text-slate-950'
                : toastMessage.tone === 'error'
                  ? 'border-red-900 bg-red-700 text-white'
                  : 'border-emerald-900 bg-emerald-800 text-white'
            }`}
          >
            {toastMessage.tone === 'offline' ? (
              <CloudOff className="h-5 w-5 shrink-0" />
            ) : toastMessage.tone === 'error' ? (
              <AlertTriangle className="h-5 w-5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0" />
            )}
            <span>{toastMessage.text}</span>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 sm:px-6 pt-5 space-y-6 print:max-w-none print:px-0 print:pt-0 print:space-y-0">
        {/* Bar Identitas Pengguna, Tombol Install Mobile & Pengalih Simulasi Role (khusus Admin) */}
        <section className="print:hidden flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl border-2 border-slate-900 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-slate-600">
                Petugas Aktif · Role:{' '}
                <span className="font-extrabold text-emerald-800 uppercase">
                  {effectiveRole}
                </span>
              </p>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-950">
                {displayName}
              </h1>
            </div>
            <div className="sm:hidden">
              <PWAInstallButton />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {actualRole === 'admin' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-700">
                  <Shield className="h-4 w-4 text-emerald-800" />
                  <span>Tampilan Role:</span>
                </span>
                <div className="inline-flex flex-wrap rounded-xl border border-slate-300 bg-slate-100 p-1">
                  {(['admin', 'pengawas', 'mandor', 'staff'] as UserRole[]).map((roleItem) => (
                    <button
                      key={roleItem}
                      type="button"
                      onClick={() => setSimulatedRole(roleItem === 'admin' ? null : roleItem)}
                      className={`min-h-[38px] rounded-lg px-3 py-1 text-xs font-extrabold capitalize cursor-pointer transition-colors ${
                        effectiveRole === roleItem
                          ? 'bg-slate-950 text-white'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      {roleItem}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {canInput && notifPermission === 'default' && (
              <button
                type="button"
                onClick={handleEnableNotifications}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-amber-800 bg-amber-100 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-amber-200 cursor-pointer whitespace-nowrap shrink-0"
              >
                <BellRing className="h-4 w-4 text-amber-900 shrink-0" />
                <span>Aktifkan Notifikasi &gt; 36 Jam</span>
              </button>
            )}

            {canInput && activeTab !== 'input' && (
              <button
                type="button"
                onClick={() => setActiveTab('input')}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-5 w-5" />
                <span>Input Tebang</span>
              </button>
            )}
          </div>
        </section>

        {/* Peringatan Offline Persisten saat tidak ada sinyal */}
        {!isOnline && (
          <section className="print:hidden rounded-2xl border-2 border-amber-800 bg-amber-100 p-4 flex items-start gap-3 text-slate-950">
            <WifiOff className="h-6 w-6 text-amber-900 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm sm:text-base font-extrabold">
                Sinyal Kebun Terputus — Mode Offline Aktif
              </p>
              <p className="mt-0.5 text-xs sm:text-sm font-semibold text-slate-800">
                Data kebun terakhir tetap tersedia. Setiap input atau penyelesaian tebangan disimpan secara lokal dengan ikon &ldquo;Menunggu Sinyal&rdquo; dan otomatis disinkronkan saat internet kembali.
              </p>
            </div>
          </section>
        )}

        {/* Perizinan GPS sekali saat awal membuka aplikasi */}
        {appGps.showStartupPrompt && (
          <section className="print:hidden rounded-2xl border-2 border-sky-800 bg-sky-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-slate-950">
            <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm font-bold text-sky-950">
              <LocateFixed className="h-5 w-5 text-sky-700 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                Izinkan GPS sekarang agar Tracking Tebang dan rute ke petak langsung siap tanpa meminta izin berulang kali?
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => appGps.enableGps(true)}
                className="min-h-[40px] rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-sky-800 whitespace-nowrap cursor-pointer"
              >
                Izinkan GPS
              </button>
              <button
                type="button"
                onClick={appGps.dismissStartupPrompt}
                className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-extrabold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Nanti Saja</span>
              </button>
            </div>
          </section>
        )}

        {/* Panduan Izin Firestore jika proyek monitoring-tebang belum membuka akses atau delete harvest_programs */}
        {firestoreError && (
          <section className="print:hidden rounded-2xl border-2 border-red-800 bg-red-50 p-5 space-y-3 text-slate-950">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-6 w-6 text-red-800 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <h2 className="text-base sm:text-lg font-extrabold text-red-950">
                  {firestoreError.includes('"operationType":"delete"')
                    ? 'Izin Hapus (Delete) Ditolak oleh Firestore Rules'
                    : 'Izin Firestore Koleksi "harvest_programs" Belum Diaktifkan'}
                </h2>
                <p className="mt-1 text-sm font-semibold text-red-900">
                  Akun Anda (<span className="font-mono-tabular font-extrabold">{firebaseUser.email}</span> · UID:{' '}
                  <span className="font-mono-tabular font-extrabold">{firebaseUser.uid}</span>) terautentikasi, namun Firestore Rules pada proyek{' '}
                  <span className="font-mono-tabular font-extrabold">monitoring-tebang</span> menolak operasi{' '}
                  <span className="font-mono-tabular font-extrabold">
                    {firestoreError.includes('"operationType":"delete"') ? 'DELETE' : 'AKSES'}
                  </span>{' '}
                  pada <span className="font-mono-tabular font-extrabold">harvest_programs</span>. Salin aturan terbaru di bawah ini lalu tempel &amp; klik <strong>Publish</strong> di{' '}
                  <a
                    href="https://console.firebase.google.com/project/monitoring-tebang/firestore/rules"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-extrabold text-red-950 hover:text-red-700"
                  >
                    Firebase Console &rarr; Firestore Database &rarr; Rules
                  </a>
                  , kemudian pastikan dokumen Anda di koleksi <span className="font-mono-tabular font-extrabold">users</span> memiliki Document ID{' '}
                  <span className="font-mono-tabular font-extrabold">{firebaseUser.uid}</span> (atau NIP{' '}
                  <span className="font-mono-tabular font-extrabold">{userProfile?.nip || firebaseUser.email?.split('@')[0]}</span>) dengan field{' '}
                  <span className="font-mono-tabular font-extrabold">role: &quot;admin&quot;</span>.
                </p>
              </div>
            </div>

            <pre className="overflow-x-auto rounded-xl border-2 border-slate-900 bg-slate-950 p-3.5 font-mono-tabular text-xs text-emerald-200 leading-relaxed">
              {MONITORING_TEBANG_RULES_SNIPPET}
            </pre>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(MONITORING_TEBANG_RULES_SNIPPET);
                  setCopiedRules(true);
                  setTimeout(() => setCopiedRules(false), 3000);
                }}
                className="min-h-[48px] inline-flex items-center gap-2 rounded-xl border-2 border-slate-900 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
              >
                <Copy className="h-4 w-4" />
                <span>{copiedRules ? 'Rules Tersalin!' : 'Salin Firestore Rules'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFirestoreError(null);
                  setRetryTick((t) => t + 1);
                }}
                className="min-h-[48px] inline-flex items-center gap-2 rounded-xl bg-red-800 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-red-900 cursor-pointer"
              >
                <RotateCw className="h-4 w-4" />
                <span>Coba Muat Ulang</span>
              </button>

              <button
                type="button"
                onClick={() => setFirestoreError(null)}
                className="min-h-[48px] inline-flex items-center gap-2 rounded-xl border-2 border-red-800 bg-transparent px-4 py-2.5 text-sm font-extrabold text-red-950 hover:bg-red-100 cursor-pointer"
              >
                <span>Tutup</span>
              </button>
            </div>
          </section>
        )}

        {/* VIEW 1: DASHBOARD MONITORING SIMPEL PER PETAK */}
        {activeTab === 'dashboard' && (
          <motion.div
            key="tab-dashboard"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <PullToRefresh
              onRefresh={handleDashboardRefresh}
              disabled={Boolean(editingProgram || deletingProgram || isChangePinOpen)}
            >
              <div className="space-y-5">
            {/* Banner Ringkasan Peringatan Hari ke-3 (Kuning) & Terlambat (Merah) */}
            <div className="print:hidden">
              <DeadlineBanner
                items={enrichedPrograms}
                now={now}
                onFilterSelect={(target) => {
                  setDashboardView('monitoring');
                  setFilterTab(target);
                }}
                onSelectPetak={navigateToPetak}
              />
            </div>

            {/* Toolbar Menu Utama (Full-Width Simetris) + Pencarian */}
            <section className="print:hidden flex flex-col gap-3">
              <div
                className={`w-full grid gap-1.5 rounded-xl border-2 border-slate-900 bg-slate-100 p-1.5 ${
                  canAccessStatsAndRekap
                    ? 'grid-cols-2 sm:grid-cols-4'
                    : 'grid-cols-2'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setDashboardView('monitoring')}
                  className={`w-full inline-flex min-h-[48px] sm:min-h-[52px] items-center justify-center gap-2 rounded-lg px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                    activeDashboardView === 'monitoring'
                      ? 'bg-slate-950 text-white'
                      : 'text-slate-800 hover:bg-white'
                  }`}
                >
                  <Grid className="h-4 w-4 shrink-0" />
                  <span>Monitoring Petak</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDashboardView('peta')}
                  className={`w-full inline-flex min-h-[48px] sm:min-h-[52px] items-center justify-center gap-2 rounded-lg px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                    activeDashboardView === 'peta'
                      ? 'bg-slate-950 text-white'
                      : 'text-slate-800 hover:bg-white'
                  }`}
                >
                  <MapPinned className="h-4 w-4 shrink-0" />
                  <span>Tracking Tebang</span>
                </button>

                {canAccessStatsAndRekap && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDashboardView('stats')}
                      className={`w-full inline-flex min-h-[48px] sm:min-h-[52px] items-center justify-center gap-2 rounded-lg px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                        activeDashboardView === 'stats'
                          ? 'bg-slate-950 text-white'
                          : 'text-slate-800 hover:bg-white'
                      }`}
                    >
                      <BarChart3 className="h-4 w-4 shrink-0" />
                      <span>Statistik Vendor</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDashboardView('rekap')}
                      className={`w-full inline-flex min-h-[48px] sm:min-h-[52px] items-center justify-center gap-2 rounded-lg px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                        activeDashboardView === 'rekap'
                          ? 'bg-slate-950 text-white'
                          : 'text-slate-800 hover:bg-white'
                      }`}
                    >
                      <ClipboardCheck className="h-4 w-4 shrink-0" />
                      <span>Rekapitulasi Kinerja</span>
                    </button>
                  </>
                )}
              </div>

              {activeDashboardView === 'monitoring' && (
                <div className="relative w-full">
                  <Search className="h-4 w-4 text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nomor petak, vendor, rombongan..."
                    className="w-full min-h-[46px] rounded-xl border-2 border-slate-900 bg-white pl-10 pr-4 py-2 text-sm font-bold text-slate-950 placeholder:text-slate-500 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              )}
            </section>

            <motion.div
              key={`dashboard-view-${activeDashboardView}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {activeDashboardView === 'peta' ? (
                <PetakMapView
                  programs={programs}
                  now={now}
                  appGps={appGps}
                  focusedPetakNo={focusedMapPetak}
                  onFocusedPetakHandled={handleFocusedMapHandled}
                  onOpenPetakMonitoring={(noBlok) => navigateToPetak(noBlok)}
                />
              ) : activeDashboardView === 'rekap' && canAccessStatsAndRekap ? (
                <RekapitulasiKinerjaSection
                  programs={programs}
                  users={allUsers}
                  now={now}
                />
              ) : activeDashboardView === 'stats' && canAccessStatsAndRekap ? (
                <div className="print:hidden space-y-6">
                  <StatusStatsChart
                    programs={programs}
                    now={now}
                    onNavigateToMonitoring={(targetFilter, search) => {
                      setFilterTab(targetFilter);
                      setSearchQuery(search ?? '');
                      setDashboardView('monitoring');
                    }}
                  />

                  <VendorStatsSection
                    programs={programs}
                    now={now}
                    onSelectVendor={(vendorName) => {
                      setSearchQuery(vendorName);
                      setFilterTab('all');
                      setDashboardView('monitoring');
                    }}
                  />
                </div>
              ) : dataLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-48 rounded-2xl border-2 border-slate-200 bg-white animate-pulse p-5"
                    />
                  ))}
                </div>
              ) : (
                <PetakMonitoringView
                  programs={programs}
                  filterTab={filterTab}
                  onFilterTabChange={setFilterTab}
                  searchQuery={searchQuery}
                  effectiveRole={effectiveRole}
                  currentUserId={firebaseUser.uid}
                  now={now}
                  onComplete={handleCompleteProgram}
                  onEdit={(p) => setEditingProgram(p)}
                  onDelete={
                    actualRole === 'admin' && effectiveRole === 'admin'
                      ? (p) => {
                          setDeleteModalError(null);
                          setDeletingProgram(p);
                        }
                      : undefined
                  }
                  canInput={canInput}
                  onOpenInput={() => setActiveTab('input')}
                  focusedPetakRequest={focusedPetakRequest}
                  onFocusedPetakHandled={handleFocusedPetakHandled}
                  onOpenPetakMap={navigateToPetakMap}
                />
              )}
            </motion.div>
              </div>
            </PullToRefresh>
          </motion.div>
        )}

        {/* VIEW 2: FORM INPUT PROGRAM TEBANG (PENGAWAS / ADMIN) */}
        {activeTab === 'input' && canInput && (
          <motion.div
            key="tab-input"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="max-w-2xl mx-auto"
          >
            <ProgramFormView
              mode="create"
              workerName={displayName}
              isOnline={isOnline}
              isAdmin={effectiveRole === 'admin'}
              onSubmit={handleCreateProgram}
              onCancel={() => setActiveTab('dashboard')}
            />
          </motion.div>
        )}

        {/* VIEW 3: EXPORT LAPORAN CSV (KHUSUS STAFF) */}
        {activeTab === 'report' && effectiveRole === 'staff' && (
          <motion.div
            key="tab-report"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <ExportReportSection
              programs={programs}
              users={allUsers}
              currentUserId={firebaseUser.uid}
              currentUserNip={userProfile?.nip || firebaseUser.email?.split('@')[0]}
              now={now}
              showPreviewTable={true}
            />
          </motion.div>
        )}

        {/* VIEW 4: PANEL ADMIN & EXPORT CSV */}
        {activeTab === 'admin' && effectiveRole === 'admin' && (
          <motion.div
            key="tab-admin"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <AdminPanel
              programs={programs}
              users={allUsers}
              currentUserId={firebaseUser.uid}
              currentUserEmail={firebaseUser.email}
              currentUserNip={userProfile?.nip || firebaseUser.email?.split('@')[0]}
              currentUserDocId={userProfile?.docId}
              now={now}
              onEditProgram={(p) => setEditingProgram(p)}
              onDeleteProgram={handleDeleteProgram}
              onUpdateUserRole={handleUpdateUserRole}
              onRetrySync={() => {
                setFirestoreError(null);
                setRetryTick((t) => t + 1);
              }}
            />
          </motion.div>
        )}
      </main>

      {/* Modal Edit Program Tebang */}
      {editingProgram && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-950/70 p-4 flex items-start sm:items-center justify-center">
          <div className="w-full max-w-2xl my-6">
            <ProgramFormView
              mode="edit"
              initialData={editingProgram}
              isOnline={isOnline}
              isAdmin={effectiveRole === 'admin'}
              onSubmit={handleUpdateProgram}
              onCancel={() => setEditingProgram(null)}
            />
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus (Khusus Admin) */}
      {deletingProgram && actualRole === 'admin' && effectiveRole === 'admin' && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border-2 border-red-800 bg-white p-6 shadow-xl">
            <h3 className="text-xl font-extrabold text-slate-950">
              Hapus Program Tebang?
            </h3>
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Data <strong>{deletingProgram.namaRombongan}</strong> ({deletingProgram.nomorPetak} / {deletingProgram.kodeAncakan}) akan dihapus permanen.
            </p>
            {deleteModalError && (
              <div className="mt-3 rounded-xl border-2 border-red-700 bg-red-50 p-3 text-xs font-bold text-red-900">
                {deleteModalError}
              </div>
            )}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setDeleteModalError(null);
                  setDeletingProgram(null);
                }}
                disabled={deletingSubmitting}
                className="min-h-[50px] rounded-xl border-2 border-slate-900 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmCardDelete}
                disabled={deletingSubmitting}
                className="min-h-[50px] rounded-xl bg-red-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-red-800 cursor-pointer"
              >
                {deletingSubmitting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ChangePinModal
        isOpen={isChangePinOpen && canChangePin}
        onClose={() => setIsChangePinOpen(false)}
        onSubmitPin={handleUpdatePin}
        onRequireReauthSignOut={handleSignOut}
        isOnline={isOnline}
        userName={displayName}
      />

      <div className="print:hidden">
        <MobileBottomNav
          activeTab={activeTab}
          onTabChange={setActiveTab}
          effectiveRole={effectiveRole}
        />
      </div>
    </div>
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
