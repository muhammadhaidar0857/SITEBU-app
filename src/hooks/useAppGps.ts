import { useCallback, useEffect, useRef, useState } from 'react';

const GPS_CONSENT_STORAGE_KEY = 'sitebu_gps_consent';
type GpsConsentChoice = 'granted' | 'dismissed';

export interface AppGpsLocation {
  lat: number;
  lng: number;
  accuracy: number;
}

export interface AppGpsState {
  gpsEnabled: boolean;
  gpsLoading: boolean;
  gpsError: string | null;
  userLocation: AppGpsLocation | null;
  gpsHeading: number | null;
  gpsSpeed: number | null;
  compassPermissionTick: number;
  showStartupPrompt: boolean;
  enableGps: (fromUserAction?: boolean) => void;
  disableGps: () => void;
  dismissStartupPrompt: () => void;
  clearGpsError: () => void;
  requestCompassPermission: () => void;
}

function readStoredConsent(): GpsConsentChoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(GPS_CONSENT_STORAGE_KEY);
    return val === 'granted' || val === 'dismissed' ? val : null;
  } catch {
    return null;
  }
}

function writeStoredConsent(choice: GpsConsentChoice) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GPS_CONSENT_STORAGE_KEY, choice);
  } catch {
    // Abaikan jika localStorage dibatasi browser
  }
}

export function useAppGps(isAuthenticated: boolean): AppGpsState {
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [userLocation, setUserLocation] = useState<AppGpsLocation | null>(null);
  const [gpsHeading, setGpsHeading] = useState<number | null>(null);
  const [gpsSpeed, setGpsSpeed] = useState<number | null>(null);
  const [compassPermissionTick, setCompassPermissionTick] = useState(0);
  const [showStartupPrompt, setShowStartupPrompt] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const startupCheckedRef = useRef(false);
  const compassPermRequestedRef = useRef(false);

  const requestCompassPermission = useCallback(() => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return;
    const DeviceOrientationWithPerm = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DeviceOrientationWithPerm?.requestPermission !== 'function') return;
    if (compassPermRequestedRef.current) return;
    compassPermRequestedRef.current = true;

    DeviceOrientationWithPerm.requestPermission()
      .then((state) => {
        if (state === 'granted') {
          setCompassPermissionTick((prev) => prev + 1);
        } else {
          compassPermRequestedRef.current = false;
        }
      })
      .catch(() => {
        compassPermRequestedRef.current = false;
      });
  }, []);

  const stopWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const enableGps = useCallback(
    (fromUserAction = true) => {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        if (fromUserAction) {
          setGpsError('Browser atau perangkat ini tidak mendukung layanan GPS.');
        }
        setShowStartupPrompt(false);
        return;
      }

      stopWatch();
      setGpsEnabled(true);
      setGpsLoading(true);
      setGpsError(null);
      setShowStartupPrompt(false);

      if (fromUserAction) {
        writeStoredConsent('granted');
        // Pada iOS Safari 13+, izin sensor kompas harus diminta di dalam interaksi klik pengguna
        requestCompassPermission();
      }

      const handleGeoSuccess = (pos: GeolocationPosition) => {
        writeStoredConsent('granted');
        setUserLocation({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 20),
        });
        if (typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)) {
          setGpsHeading(((pos.coords.heading % 360) + 360) % 360);
        }
        setGpsSpeed(
          typeof pos.coords.speed === 'number' && !Number.isNaN(pos.coords.speed)
            ? pos.coords.speed
            : null
        );
        setGpsLoading(false);
        setGpsError(null);
      };

      const handleGeoError = (err: GeolocationPositionError) => {
        stopWatch();
        setGpsEnabled(false);
        setGpsLoading(false);

        if (!fromUserAction && err.code === err.PERMISSION_DENIED) {
          return;
        }

        const lowerMsg = (err.message || '').toLowerCase();
        if (lowerMsg.includes('permissions policy') || lowerMsg.includes('feature policy')) {
          setGpsError(
            'Izin GPS belum aktif di bingkai preview. Muat ulang halaman ini atau buka aplikasi di tab browser penuh agar Chrome dapat meminta izin lokasi.'
          );
        } else if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            'Izin GPS ditolak. Ketuk ikon setelan di sebelah alamat browser lalu ubah Lokasi menjadi Izinkan, kemudian tekan Hidupkan GPS.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError('Sinyal lokasi GPS belum tersedia. Pastikan Lokasi (GPS) di perangkat aktif.');
        } else {
          setGpsError('Waktu pencarian lokasi GPS habis. Coba lagi di area yang lebih terbuka.');
        }
      };

      const startContinuousWatch = () => {
        watchIdRef.current = navigator.geolocation.watchPosition(
          handleGeoSuccess,
          handleGeoError,
          {
            enableHighAccuracy: true,
            maximumAge: 1000,
            timeout: 20000,
          }
        );
      };

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          handleGeoSuccess(pos);
          startContinuousWatch();
        },
        (err) => {
          if (err.code === err.TIMEOUT) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                handleGeoSuccess(pos);
                startContinuousWatch();
              },
              handleGeoError,
              {
                enableHighAccuracy: false,
                maximumAge: 30000,
                timeout: 12000,
              }
            );
            return;
          }
          handleGeoError(err);
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5000,
          timeout: 12000,
        }
      );
    },
    [stopWatch, requestCompassPermission]
  );

  const disableGps = useCallback(() => {
    stopWatch();
    setGpsEnabled(false);
    setGpsLoading(false);
    setUserLocation(null);
    setGpsHeading(null);
    setGpsSpeed(null);
    setGpsError(null);
    writeStoredConsent('dismissed');
  }, [stopWatch]);

  const dismissStartupPrompt = useCallback(() => {
    setShowStartupPrompt(false);
    writeStoredConsent('dismissed');
  }, []);

  const clearGpsError = useCallback(() => {
    setGpsError(null);
  }, []);

  // Cek izin GPS hanya sekali saat awal membuka aplikasi setelah login
  useEffect(() => {
    if (!isAuthenticated) {
      startupCheckedRef.current = false;
      stopWatch();
      setGpsEnabled(false);
      setUserLocation(null);
      setShowStartupPrompt(false);
      return;
    }

    if (startupCheckedRef.current) return;
    startupCheckedRef.current = true;

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return;
    }

    const stored = readStoredConsent();
    if (stored === 'granted') {
      enableGps(false);
      return;
    }
    if (stored === 'dismissed') {
      setShowStartupPrompt(false);
      return;
    }

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (perm.state === 'granted') {
            writeStoredConsent('granted');
            enableGps(false);
          } else if (perm.state === 'denied') {
            writeStoredConsent('dismissed');
            setShowStartupPrompt(false);
          } else {
            setShowStartupPrompt(true);
          }
        })
        .catch(() => {
          setShowStartupPrompt(true);
        });
    } else {
      setShowStartupPrompt(true);
    }
  }, [isAuthenticated, enableGps, stopWatch]);

  useEffect(() => {
    return () => {
      stopWatch();
    };
  }, [stopWatch]);

  return {
    gpsEnabled,
    gpsLoading,
    gpsError,
    userLocation,
    gpsHeading,
    gpsSpeed,
    compassPermissionTick,
    showStartupPrompt,
    enableGps,
    disableGps,
    dismissStartupPrompt,
    clearGpsError,
    requestCompassPermission,
  };
}
