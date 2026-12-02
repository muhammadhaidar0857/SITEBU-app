import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  LocateFixed,
  LocateOff,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  RotateCw,
  Route,
  Search,
  X,
} from 'lucide-react';
import { DIVISI3_MAP_PLOTS } from '../data/divisi3MapPlots';
import { AppGpsState } from '../hooks/useAppGps';
import { HarvestProgram } from '../types/harvest';
import {
  ActiveMapActions,
  ActiveRouteState,
  EnrichedMapPlot,
  LatLngPoint,
  MapCameraState,
} from '../types/map';
import {
  normalizeNoBlok,
  PlotMapDurationCategory,
  resolvePlotDurationVisual,
} from '../utils/utmConverter';
import { PetakLeafletMap } from './PetakLeafletMap';

interface PetakMapViewProps {
  programs: HarvestProgram[];
  now: Date;
  appGps: AppGpsState;
  focusedPetakNo?: string | null;
  onFocusedPetakHandled?: () => void;
  onOpenPetakMonitoring?: (nomorPetak: string) => void;
}

type ViewFilterMode = 'all' | 'active';

const DEFAULT_CENTER: LatLngPoint = { lat: -4.707, lng: 105.343 };
const DEFAULT_ZOOM = 13;
const TARGET_LUAS_STORAGE_KEY = 'sitebu_luas_program_tebang_ha';

function getCategoryPriority(category: PlotMapDurationCategory): number {
  if (category === 'durasi_lebih_3_hari') return 4;
  if (category === 'durasi_hari_3') return 3;
  if (category === 'durasi_1_2_hari') return 2;
  if (category === 'selesai') return 1;
  return 0;
}

function formatHa(value: number): string {
  return value.toLocaleString('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function calculateDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistanceLabel(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toLocaleString('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} km`;
}

function formatDurationLabel(seconds: number): string {
  const totalMins = Math.max(1, Math.round(seconds / 60));
  if (totalMins < 60) return `±${totalMins} mnt`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `±${hours} jam ${mins} mnt` : `±${hours} jam`;
}

function normalizeHeadingDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function getScreenOrientationAngle(): number {
  if (typeof window === 'undefined') return 0;
  const screenAngle = window.screen?.orientation?.angle;
  if (typeof screenAngle === 'number' && Number.isFinite(screenAngle)) {
    return screenAngle;
  }
  const legacyOrientation = (window as Window & { orientation?: number }).orientation;
  return typeof legacyOrientation === 'number' && Number.isFinite(legacyOrientation)
    ? legacyOrientation
    : 0;
}

// Hitung azimuth kompas sejati untuk posisi ponsel datar maupun miring/tegak (alpha, beta, gamma)
function computeTiltCompensatedHeading(
  alphaDeg: number,
  betaDeg: number | null,
  gammaDeg: number | null,
  screenAngleDeg: number
): number {
  const degToRad = Math.PI / 180;
  const alpha = alphaDeg * degToRad;
  const beta = (betaDeg ?? 0) * degToRad;
  const gamma = (gammaDeg ?? 0) * degToRad;
  const screenRad = screenAngleDeg * degToRad;

  const cA = Math.cos(alpha);
  const sA = Math.sin(alpha);
  const cB = Math.cos(beta);
  const sB = Math.sin(beta);
  const cG = Math.cos(gamma);
  const sG = Math.sin(gamma);

  // Kolom rotasi W3C (ENU: Timur = E, Utara = N)
  const col1E = cA * cG - sA * sB * sG;
  const col1N = sA * cG + cA * sB * sG;
  const col2E = -cB * sA;
  const col2N = cA * cB;

  // Vektor arah atas layar sesuai orientasi rotasi layar perangkat
  const ux = Math.sin(screenRad);
  const uy = Math.cos(screenRad);
  const upE = ux * col1E + uy * col2E;
  const upN = ux * col1N + uy * col2N;
  const upLenSq = upE * upE + upN * upN;

  // Vektor arah belakang ponsel (-Z) untuk dipakai saat ponsel dipegang hampir tegak lurus
  const backE = -cA * sG - sA * sB * cG;
  const backN = -sA * sG + cA * sB * cG;
  const backLenSq = backE * backE + backN * backN;

  let vx = upE;
  let vy = upN;

  if (upLenSq < 0.22 && backLenSq > 0.08) {
    const upLen = Math.sqrt(Math.max(upLenSq, 1e-6));
    const backLen = Math.sqrt(backLenSq);
    const nUpE = upE / upLen;
    const nUpN = upN / upLen;
    const nBackE = backE / backLen;
    const nBackN = backN / backLen;

    if (upLenSq < 0.04) {
      vx = nBackE;
      vy = nBackN;
    } else if (nUpE * nBackE + nUpN * nBackN >= 0) {
      const wUp = Math.max(0, Math.min(1, (upLenSq - 0.04) / 0.18));
      vx = wUp * nUpE + (1 - wUp) * nBackE;
      vy = wUp * nUpN + (1 - wUp) * nBackN;
    }
  }

  const heading = Math.atan2(vx, vy) * (180 / Math.PI);
  return normalizeHeadingDegrees(heading);
}

export const PetakMapView: React.FC<PetakMapViewProps> = ({
  programs,
  now,
  appGps,
  focusedPetakNo,
  onFocusedPetakHandled,
  onOpenPetakMonitoring,
}) => {
  const {
    gpsEnabled,
    gpsLoading,
    gpsError,
    userLocation,
    gpsHeading,
    gpsSpeed,
    compassPermissionTick,
    enableGps,
    disableGps,
    clearGpsError,
    requestCompassPermission,
  } = appGps;

  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewFilterMode>('all');
  const [selectedBlokKey, setSelectedBlokKey] = useState<string | null>(null);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [leafletMapReady, setLeafletMapReady] = useState(false);
  const [compassFlipped180, setCompassFlipped180] = useState(true);
  const [activeRouteTargetKey, setActiveRouteTargetKey] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<ActiveRouteState | null>(null);
  const [programLuasInput, setProgramLuasInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(TARGET_LUAS_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });

  const viewportRef = useRef<MapCameraState>({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM });
  const hasInitializedViewportRef = useRef(false);
  const leafletActionsRef = useRef<ActiveMapActions | null>(null);
  const hasCenteredUserRef = useRef(false);
  const suppressAutoUserCenterRef = useRef(Boolean(focusedPetakNo));
  const pendingFocusBlokKeyRef = useRef<string | null>(null);
  const lastAutoSearchBlokRef = useRef<string | null>(null);
  const lastRouteOriginRef = useRef<{ lat: number; lng: number; targetKey: string } | null>(null);
  const routeRequestIdRef = useRef<number>(0);

  // Ref orientasi arah perangkat & penunjuk arah 60fps pada marker Posisi Anda
  const userConeContainerRef = useRef<HTMLDivElement | null>(null);
  const rawHeadingRef = useRef<number | null>(null);
  const targetHeadingRef = useRef<number | null>(null);
  const renderedAngleRef = useRef<number | null>(null);
  const compassFlipped180Ref = useRef<boolean>(true);
  const relativeCompassOffsetRef = useRef<number | null>(null);
  const lastRelativeAlphaHeadingRef = useRef<number | null>(null);
  const lastGpsTravelHeadingRef = useRef<number | null>(null);
  const lastCompassUpdateMsRef = useRef<number>(0);
  const syncConeImmediateRef = useRef<(() => void) | null>(null);

  const handleToggleCompass180 = useCallback(() => {
    requestCompassPermission();
    setCompassFlipped180((prev) => {
      const next = !prev;
      compassFlipped180Ref.current = next;
      if (rawHeadingRef.current !== null) {
        targetHeadingRef.current = normalizeHeadingDegrees(
          rawHeadingRef.current + (next ? 180 : 0)
        );
        syncConeImmediateRef.current?.();
      }
      return next;
    });
  }, [requestCompassPermission]);

  const handleLeafletMapReady = useCallback((actions: ActiveMapActions | null) => {
    leafletActionsRef.current = actions;
    setLeafletMapReady(Boolean(actions));
  }, []);

  const handleViewportChange = useCallback((vp: MapCameraState) => {
    viewportRef.current = vp;
    hasInitializedViewportRef.current = true;
  }, []);

  const handleSelectPlot = useCallback((blokKey: string) => {
    setSelectedBlokKey(blokKey);
  }, []);

  const handleEnableGps = useCallback(() => {
    suppressAutoUserCenterRef.current = false;
    hasCenteredUserRef.current = false;
    enableGps(true);
  }, [enableGps]);

  const handleDisableGps = useCallback(() => {
    disableGps();
    routeRequestIdRef.current += 1;
    setActiveRouteTargetKey(null);
    setActiveRoute(null);
    setRouteLoading(false);
    setRouteError(null);
    lastRouteOriginRef.current = null;
    rawHeadingRef.current = null;
    targetHeadingRef.current = null;
    renderedAngleRef.current = null;
    relativeCompassOffsetRef.current = null;
    lastRelativeAlphaHeadingRef.current = null;
    lastGpsTravelHeadingRef.current = null;
    lastCompassUpdateMsRef.current = 0;
  }, [disableGps]);

  const handleFocusUserLocation = () => {
    requestCompassPermission();
    const actions = leafletActionsRef.current;
    if (!userLocation || !actions) return;
    suppressAutoUserCenterRef.current = false;
    actions.panToAndZoom(userLocation.lat, userLocation.lng, 16);
  };

  // Fokus otomatis sekali saat posisi GPS pertama kali ditemukan
  useEffect(() => {
    const actions = leafletActionsRef.current;
    if (!gpsEnabled || !userLocation || !leafletMapReady || !actions) {
      return;
    }
    if (
      hasCenteredUserRef.current ||
      suppressAutoUserCenterRef.current ||
      focusedPetakNo ||
      pendingFocusBlokKeyRef.current
    ) {
      hasCenteredUserRef.current = true;
      return;
    }
    hasCenteredUserRef.current = true;
    actions.panToAndZoom(userLocation.lat, userLocation.lng, 15);
  }, [gpsEnabled, userLocation, leafletMapReady, focusedPetakNo]);

  // Sinkronkan arah GPS (saat pengguna bergerak) ke penunjuk arah & kalibrasi sensor relatif
  useEffect(() => {
    if (!gpsEnabled || gpsHeading === null || !Number.isFinite(gpsHeading)) return;
    const normalizedGps = normalizeHeadingDegrees(gpsHeading);
    const movingFastEnough = gpsSpeed === null || gpsSpeed >= 0.5;
    if (movingFastEnough) {
      lastGpsTravelHeadingRef.current = normalizedGps;
      if (lastRelativeAlphaHeadingRef.current !== null) {
        relativeCompassOffsetRef.current = normalizeHeadingDegrees(
          normalizedGps - lastRelativeAlphaHeadingRef.current
        );
      }
      if (Date.now() - lastCompassUpdateMsRef.current > 2000) {
        rawHeadingRef.current = normalizedGps;
        targetHeadingRef.current = normalizeHeadingDegrees(
          normalizedGps + (compassFlipped180Ref.current ? 180 : 0)
        );
        syncConeImmediateRef.current?.();
      }
    }
  }, [gpsEnabled, gpsHeading, gpsSpeed]);

  // Baca sensor orientasi perangkat secara langsung pada 60fps dengan respons tinggi
  useEffect(() => {
    if (!gpsEnabled || typeof window === 'undefined') {
      rawHeadingRef.current = null;
      targetHeadingRef.current = null;
      renderedAngleRef.current = null;
      return;
    }

    let isActive = true;
    let rafId: number | null = null;
    let lastFrameTime = performance.now();
    let hasAbsoluteEvent = false;
    let lastAbsoluteEventMs = 0;
    let lastSensorFusionMs = 0;
    let cachedConeEl: HTMLDivElement | null = null;
    let orientationSensor: {
      quaternion?: [number, number, number, number];
      populateMatrix?: (target: Float32Array) => void;
      start: () => void;
      stop: () => void;
      addEventListener: (type: string, listener: EventListener) => void;
      removeEventListener: (type: string, listener: EventListener) => void;
    } | null = null;

    const getConeElement = (): HTMLDivElement | null => {
      if (cachedConeEl && cachedConeEl.isConnected) return cachedConeEl;
      const wrapper = userConeContainerRef.current;
      if (!wrapper) return null;
      cachedConeEl = wrapper.querySelector<HTMLDivElement>('[data-heading-cone="true"]');
      return cachedConeEl;
    };

    const applyConeRotation = (nowMs: number) => {
      const target = targetHeadingRef.current;
      const coneEl = getConeElement();
      if (!coneEl || target === null) return false;

      const dtSeconds = Math.min(Math.max((nowMs - lastFrameTime) / 1000, 0.004), 0.05);
      lastFrameTime = nowMs;

      let current = renderedAngleRef.current;
      let needsAnotherFrame = false;

      if (current === null) {
        current = target;
      } else {
        const shortestDelta = ((target - current + 540) % 360) - 180;
        if (Math.abs(shortestDelta) <= 0.25) {
          current = target;
        } else {
          // Respons cepat (~90% tercapai dalam ~40ms) tanpa terasa patah
          const alpha = Math.min(1, 1 - Math.exp(-52 * dtSeconds));
          current += shortestDelta * alpha;
          needsAnotherFrame = true;
        }
      }

      renderedAngleRef.current = current;
      coneEl.style.transform = `rotate(${current.toFixed(1)}deg)`;
      if (coneEl.style.opacity !== '1') {
        coneEl.style.opacity = '1';
      }
      return needsAnotherFrame;
    };

    const scheduleConeTick = () => {
      if (!isActive || rafId !== null) return;
      lastFrameTime = performance.now();
      const step = (frameNow: number) => {
        rafId = null;
        if (!isActive) return;
        if (applyConeRotation(frameNow)) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
    };

    const pushRawHeading = (rawDeg: number, fromCompassSensor: boolean) => {
      if (!isActive || !Number.isFinite(rawDeg)) return;
      const cleanRaw = normalizeHeadingDegrees(rawDeg);
      if (fromCompassSensor) {
        lastCompassUpdateMsRef.current = Date.now();
      }
      rawHeadingRef.current = cleanRaw;
      targetHeadingRef.current = normalizeHeadingDegrees(
        cleanRaw + (compassFlipped180Ref.current ? 180 : 0)
      );

      // Terapkan langsung pada frame ini agar gerakan kompas terasa seketika
      if (applyConeRotation(performance.now())) {
        scheduleConeTick();
      }
    };

    syncConeImmediateRef.current = () => {
      if (!isActive) return;
      if (applyConeRotation(performance.now())) {
        scheduleConeTick();
      }
    };

    // Sinkronkan cepat jika marker GPS baru muncul setelah arah sudah terbaca
    const initPollId = window.setInterval(() => {
      if (!isActive) return;
      if (targetHeadingRef.current !== null && getConeElement()) {
        if (applyConeRotation(performance.now())) {
          scheduleConeTick();
        }
        window.clearInterval(initPollId);
      }
    }, 120);

    // 1. Prioritaskan AbsoluteOrientationSensor (60Hz sensor fusion terkalibrasi di Android Chrome)
    type OrientationSensorCtor = new (opts: {
      frequency: number;
      referenceFrame: 'screen' | 'device';
    }) => NonNullable<typeof orientationSensor>;

    const SensorCtor = (
      window as unknown as { AbsoluteOrientationSensor?: OrientationSensorCtor }
    ).AbsoluteOrientationSensor;

    let sensorMatrix: Float32Array | null = null;
    const handleSensorReading = () => {
      if (!orientationSensor) return;
      let r12: number;
      let r22: number;
      let r13: number;
      let r23: number;

      if (typeof orientationSensor.populateMatrix === 'function') {
        if (!sensorMatrix) sensorMatrix = new Float32Array(16);
        orientationSensor.populateMatrix(sensorMatrix);
        r12 = sensorMatrix[4];
        r22 = sensorMatrix[5];
        r13 = sensorMatrix[8];
        r23 = sensorMatrix[9];
      } else if (orientationSensor.quaternion) {
        const [x, y, z, w] = orientationSensor.quaternion;
        r12 = 2 * (x * y - w * z);
        r22 = 1 - 2 * (x * x + z * z);
        r13 = 2 * (x * z + w * y);
        r23 = 2 * (y * z - w * x);
      } else {
        return;
      }

      const upLenSq = r12 * r12 + r22 * r22;
      const backE = -r13;
      const backN = -r23;
      const backLenSq = backE * backE + backN * backN;

      let vx = r12;
      let vy = r22;

      if (upLenSq < 0.22 && backLenSq > 0.08) {
        const upLen = Math.sqrt(Math.max(upLenSq, 1e-6));
        const backLen = Math.sqrt(backLenSq);
        const nUpE = r12 / upLen;
        const nUpN = r22 / upLen;
        const nBackE = backE / backLen;
        const nBackN = backN / backLen;

        if (upLenSq < 0.04) {
          vx = nBackE;
          vy = nBackN;
        } else if (nUpE * nBackE + nUpN * nBackN >= 0) {
          const wUp = Math.max(0, Math.min(1, (upLenSq - 0.04) / 0.18));
          vx = wUp * nUpE + (1 - wUp) * nBackE;
          vy = wUp * nUpN + (1 - wUp) * nBackN;
        }
      }

      const headingDeg = normalizeHeadingDegrees(Math.atan2(vx, vy) * (180 / Math.PI));
      const nowMs = Date.now();
      lastSensorFusionMs = nowMs;
      lastAbsoluteEventMs = nowMs;
      hasAbsoluteEvent = true;
      pushRawHeading(headingDeg, true);
    };

    if (typeof SensorCtor === 'function') {
      try {
        orientationSensor = new SensorCtor({
          frequency: 60,
          referenceFrame: 'screen',
        });
        orientationSensor.addEventListener('reading', handleSensorReading);
        orientationSensor.addEventListener('error', () => {
          orientationSensor = null;
        });
        orientationSensor.start();
      } catch {
        orientationSensor = null;
      }
    }

    // 2. Fallback event deviceorientationabsolute & deviceorientation (termasuk iOS webkitCompassHeading)
    const handleOrientation = (event: DeviceOrientationEvent, isAbsoluteSource: boolean) => {
      const nowMs = Date.now();

      // Hindari tabrakan data jika AbsoluteOrientationSensor baru saja aktif memberi bacaan segar
      if (nowMs - lastSensorFusionMs < 250) {
        return;
      }

      const webkitHeading = (
        event as DeviceOrientationEvent & { webkitCompassHeading?: number }
      ).webkitCompassHeading;

      if (typeof webkitHeading === 'number' && Number.isFinite(webkitHeading)) {
        hasAbsoluteEvent = true;
        lastAbsoluteEventMs = nowMs;
        pushRawHeading(webkitHeading, true);
        return;
      }

      if (event.alpha === null || !Number.isFinite(event.alpha)) return;

      const screenAngle = getScreenOrientationAngle();
      const tiltedHeading = computeTiltCompensatedHeading(
        event.alpha,
        event.beta,
        event.gamma,
        screenAngle
      );

      if (isAbsoluteSource || event.absolute) {
        hasAbsoluteEvent = true;
        lastAbsoluteEventMs = nowMs;
        if (lastRelativeAlphaHeadingRef.current !== null) {
          relativeCompassOffsetRef.current = normalizeHeadingDegrees(
            tiltedHeading - lastRelativeAlphaHeadingRef.current
          );
        }
        pushRawHeading(tiltedHeading, true);
      } else {
        lastRelativeAlphaHeadingRef.current = tiltedHeading;
        // Gunakan gyro relatif 60Hz saat sumber absolut belum tersedia atau terkalibrasi di sela jeda magnetometer (>35ms)
        const canBridgeWithCalibratedGyro =
          relativeCompassOffsetRef.current !== null && nowMs - lastAbsoluteEventMs > 35;
        if (!hasAbsoluteEvent || nowMs - lastAbsoluteEventMs > 180 || canBridgeWithCalibratedGyro) {
          if (
            relativeCompassOffsetRef.current === null &&
            lastGpsTravelHeadingRef.current !== null
          ) {
            relativeCompassOffsetRef.current = normalizeHeadingDegrees(
              lastGpsTravelHeadingRef.current - tiltedHeading
            );
          }
          const offset = relativeCompassOffsetRef.current ?? 0;
          pushRawHeading(normalizeHeadingDegrees(tiltedHeading + offset), true);
        }
      }
    };

    const onAbsolute = (e: Event) => handleOrientation(e as DeviceOrientationEvent, true);
    const onRelative = (e: Event) => handleOrientation(e as DeviceOrientationEvent, false);

    window.addEventListener('deviceorientationabsolute', onAbsolute, true);
    window.addEventListener('deviceorientation', onRelative, true);

    return () => {
      isActive = false;
      syncConeImmediateRef.current = null;
      window.clearInterval(initPollId);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (orientationSensor) {
        try {
          orientationSensor.removeEventListener('reading', handleSensorReading);
          orientationSensor.stop();
        } catch {
          // Abaikan error saat stop sensor
        }
      }
      window.removeEventListener('deviceorientationabsolute', onAbsolute, true);
      window.removeEventListener('deviceorientation', onRelative, true);
    };
  }, [gpsEnabled, compassPermissionTick]);

  // Kelola mode layar penuh peta (overflow body dan tombol Escape)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    if (isMapFullscreen) {
      document.body.style.overflow = 'hidden';
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isMapFullscreen) {
        setIsMapFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMapFullscreen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(TARGET_LUAS_STORAGE_KEY, programLuasInput);
    } catch {
      // Abaikan jika penyimpanan lokal dibatasi browser
    }
  }, [programLuasInput]);

  // Kelompokkan program tebang dari Firestore berdasarkan NO_BLOK yang dinormalisasi
  const programsByBlok = useMemo(() => {
    const grouped = new Map<string, HarvestProgram[]>();
    for (const prog of programs) {
      const key = normalizeNoBlok(prog.nomorPetak);
      if (!key) continue;
      const list = grouped.get(key) || [];
      list.push(prog);
      grouped.set(key, list);
    }
    return grouped;
  }, [programs]);

  const dayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const stableDayDate = useMemo(
    () => new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayKey]
  );

  // Gabungkan seluruh data koordinat petak dengan status & durasi live SITEBU
  const enrichedPlots: EnrichedMapPlot[] = useMemo(() => {
    return DIVISI3_MAP_PLOTS.map((plot) => {
      const plotPrograms = programsByBlok.get(plot.normalizedNoBlok) || [];
      return {
        ...plot,
        visual: resolvePlotDurationVisual(plotPrograms, stableDayDate),
      };
    });
  }, [programsByBlok, stableDayDate]);

  // Ringkasan detail untuk masing-masing status petak serta total & sudah ditebang
  const statusSummary = useMemo(() => {
    const stats = {
      totalCount: enrichedPlots.length,
      totalLuas: 0,
      activeCount: 0,
      activeLuas: 0,
      durasi_1_2_hari: { count: 0, luas: 0 },
      durasi_hari_3: { count: 0, luas: 0 },
      durasi_lebih_3_hari: { count: 0, luas: 0 },
      selesai: { count: 0, luas: 0 },
      belum_jadwal: { count: 0, luas: 0 },
    };

    for (const p of enrichedPlots) {
      stats.totalLuas += p.luas;
      const cat = p.visual.category;
      stats[cat].count++;
      stats[cat].luas += p.luas;
      if (p.visual.activeCount > 0) {
        stats.activeCount++;
        stats.activeLuas += p.luas;
      }
    }

    return stats;
  }, [enrichedPlots]);

  const filteredPlots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = enrichedPlots.filter((plot) => {
      if (viewMode === 'active' && plot.visual.activeCount === 0) return false;
      if (!q) return true;
      return (
        plot.noBlok.toLowerCase().includes(q) ||
        plot.kawasan.toLowerCase().includes(q) ||
        plot.ktg.toLowerCase().includes(q) ||
        plot.varietas.toLowerCase().includes(q) ||
        plot.visual.vendors.some((v) => v.toLowerCase().includes(q)) ||
        plot.visual.rombonganNames.some((r) => r.toLowerCase().includes(q))
      );
    });

    return list.sort((a, b) => {
      const prioDiff =
        getCategoryPriority(b.visual.category) - getCategoryPriority(a.visual.category);
      if (prioDiff !== 0) return prioDiff;
      return a.noBlok.localeCompare(b.noBlok, 'id', { numeric: true });
    });
  }, [enrichedPlots, viewMode, searchQuery]);

  const selectedPlot = useMemo(() => {
    if (!selectedBlokKey) return null;
    return enrichedPlots.find((p) => p.normalizedNoBlok === selectedBlokKey) || null;
  }, [enrichedPlots, selectedBlokKey]);

  // Hitung rute jalan berbasis OSRM langsung di dalam aplikasi SITEBU
  const fetchOsrmRoadRoute = async (
    originLat: number,
    originLng: number,
    plot: EnrichedMapPlot,
    shouldFitBounds: boolean
  ) => {
    const reqId = ++routeRequestIdRef.current;
    lastRouteOriginRef.current = {
      lat: originLat,
      lng: originLng,
      targetKey: plot.normalizedNoBlok,
    };
    setRouteLoading(true);
    setRouteError(null);

    const requestOsrmProfile = async (
      profile: 'driving' | 'foot'
    ): Promise<{
      roadCoords: LatLngPoint[];
      distanceMeters: number;
      durationSeconds: number | null;
    } | null> => {
      const url = `https://router.project-osrm.org/route/v1/${profile}/${originLng},${originLat};${plot.lng},${plot.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: Array<[number, number]> };
        }>;
      };
      const best = data.routes?.[0];
      const rawCoords = best?.geometry?.coordinates;
      if (data.code !== 'Ok' || !best || !Array.isArray(rawCoords) || rawCoords.length < 2) {
        return null;
      }
      const roadCoords = rawCoords
        .map(([lng, lat]) => ({ lat, lng }))
        .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
      if (roadCoords.length < 2) return null;

      return {
        roadCoords,
        distanceMeters: Math.round(best.distance ?? 0),
        durationSeconds:
          typeof best.duration === 'number' && Number.isFinite(best.duration)
            ? Math.round(best.duration)
            : null,
      };
    };

    try {
      let chosen = await requestOsrmProfile('driving');
      if (reqId !== routeRequestIdRef.current) return;

      if (!chosen) {
        chosen = await requestOsrmProfile('foot');
        if (reqId !== routeRequestIdRef.current) return;
      }

      if (!chosen) {
        setActiveRoute(null);
        const directDistance = calculateDistanceMeters(originLat, originLng, plot.lat, plot.lng);
        if (directDistance > 150_000) {
          setRouteError(
            'Lokasi perangkat terdeteksi terlalu jauh (>150 km) dari area kebun sehingga jalur jalan di peta tidak tersedia. Gunakan tombol "Navigasi Google Maps" di petak terpilih.'
          );
        } else {
          setRouteError(
            'Jalur jalan di peta tidak tersedia ke lokasi ini. Anda tetap dapat menggunakan tombol "Navigasi Google Maps".'
          );
        }
        return;
      }

      const roadStart = chosen.roadCoords[0];
      const roadEnd = chosen.roadCoords[chosen.roadCoords.length - 1];

      const startGap = calculateDistanceMeters(originLat, originLng, roadStart.lat, roadStart.lng);
      const endGap = calculateDistanceMeters(roadEnd.lat, roadEnd.lng, plot.lat, plot.lng);

      const startConnector: [LatLngPoint, LatLngPoint] | null =
        startGap > 12 ? [{ lat: originLat, lng: originLng }, roadStart] : null;
      const endConnector: [LatLngPoint, LatLngPoint] | null =
        endGap > 12 ? [roadEnd, { lat: plot.lat, lng: plot.lng }] : null;

      const totalDistance = Math.round(
        chosen.distanceMeters +
          (startConnector ? startGap : 0) +
          (endConnector ? endGap : 0)
      );

      setActiveRoute({
        targetBlokKey: plot.normalizedNoBlok,
        targetNoBlok: plot.noBlok,
        targetLat: plot.lat,
        targetLng: plot.lng,
        startConnector,
        coords: chosen.roadCoords,
        endConnector,
        distanceMeters: totalDistance,
        durationSeconds: chosen.durationSeconds,
      });
      setRouteError(null);

      if (shouldFitBounds) {
        leafletActionsRef.current?.fitBounds(
          [{ lat: originLat, lng: originLng }, ...chosen.roadCoords, { lat: plot.lat, lng: plot.lng }],
          52
        );
      }
    } catch {
      if (reqId !== routeRequestIdRef.current) return;
      setActiveRoute(null);
      setRouteError(
        'Jalur jalan di peta gagal dimuat. Pastikan koneksi internet aktif atau gunakan tombol "Navigasi Google Maps".'
      );
    } finally {
      if (reqId === routeRequestIdRef.current) {
        setRouteLoading(false);
      }
    }
  };

  const handleStartInAppRoute = useCallback(
    (plot: EnrichedMapPlot) => {
      if (!gpsEnabled || !userLocation) return;
      lastRouteOriginRef.current = null;
      setActiveRouteTargetKey(plot.normalizedNoBlok);
      void fetchOsrmRoadRoute(userLocation.lat, userLocation.lng, plot, true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gpsEnabled, userLocation]
  );

  const handleClearRoute = () => {
    routeRequestIdRef.current += 1;
    setActiveRouteTargetKey(null);
    setActiveRoute(null);
    setRouteLoading(false);
    setRouteError(null);
    lastRouteOriginRef.current = null;
  };

  // Perbarui jalur rute otomatis saat GPS berpindah >= 60 meter
  useEffect(() => {
    if (!activeRouteTargetKey || !gpsEnabled || !userLocation) {
      routeRequestIdRef.current += 1;
      setActiveRoute(null);
      setRouteLoading(false);
      setRouteError(null);
      lastRouteOriginRef.current = null;
      return;
    }

    const targetPlot = enrichedPlots.find((p) => p.normalizedNoBlok === activeRouteTargetKey);
    if (!targetPlot) {
      handleClearRoute();
      return;
    }

    const prevOrigin = lastRouteOriginRef.current;
    const movedSinceLastFetch =
      !prevOrigin ||
      prevOrigin.targetKey !== activeRouteTargetKey ||
      calculateDistanceMeters(
        prevOrigin.lat,
        prevOrigin.lng,
        userLocation.lat,
        userLocation.lng
      ) >= 60;

    if (!movedSinceLastFetch) {
      setActiveRoute((prev) => {
        if (!prev || prev.coords.length === 0) return prev;
        const roadStart = prev.coords[0];
        const startGap = calculateDistanceMeters(
          userLocation.lat,
          userLocation.lng,
          roadStart.lat,
          roadStart.lng
        );
        return {
          ...prev,
          startConnector:
            startGap > 12 ? [{ lat: userLocation.lat, lng: userLocation.lng }, roadStart] : null,
        };
      });
      return;
    }

    void fetchOsrmRoadRoute(userLocation.lat, userLocation.lng, targetPlot, !prevOrigin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRouteTargetKey, gpsEnabled, userLocation, enrichedPlots]);

  // Tangani permintaan fokus dari Detail Petak di Monitoring Petak
  useEffect(() => {
    if (!focusedPetakNo) return;
    const targetKey = normalizeNoBlok(focusedPetakNo);
    const matched = enrichedPlots.find((p) => p.normalizedNoBlok === targetKey);
    if (!matched) {
      pendingFocusBlokKeyRef.current = null;
      onFocusedPetakHandled?.();
      return;
    }

    suppressAutoUserCenterRef.current = true;
    hasCenteredUserRef.current = true;
    setViewMode('all');
    setSearchQuery('');
    setSelectedBlokKey(matched.normalizedNoBlok);

    const actions = leafletActionsRef.current;
    if (leafletMapReady && actions) {
      actions.panToAndZoom(matched.lat, matched.lng, 16);
      pendingFocusBlokKeyRef.current = null;
      onFocusedPetakHandled?.();
    } else {
      pendingFocusBlokKeyRef.current = matched.normalizedNoBlok;
    }
  }, [focusedPetakNo, enrichedPlots, leafletMapReady, onFocusedPetakHandled]);

  // Terapkan fokus petak yang tertunda begitu peta Leaflet selesai dimuat
  useEffect(() => {
    const actions = leafletActionsRef.current;
    if (!leafletMapReady || !actions || !pendingFocusBlokKeyRef.current) return;
    const pendingKey = pendingFocusBlokKeyRef.current;
    const matched = enrichedPlots.find((p) => p.normalizedNoBlok === pendingKey);
    if (matched) {
      suppressAutoUserCenterRef.current = true;
      hasCenteredUserRef.current = true;
      setViewMode('all');
      setSearchQuery('');
      setSelectedBlokKey(matched.normalizedNoBlok);
      actions.panToAndZoom(matched.lat, matched.lng, 16);
    }
    pendingFocusBlokKeyRef.current = null;
    onFocusedPetakHandled?.();
  }, [leafletMapReady, enrichedPlots, onFocusedPetakHandled]);

  // Otomatis fokus ke petak saat pencarian menyaring tepat 1 petak
  useEffect(() => {
    if (!searchQuery.trim() || filteredPlots.length !== 1) {
      lastAutoSearchBlokRef.current = null;
      return;
    }
    const onlyPlot = filteredPlots[0];
    if (lastAutoSearchBlokRef.current === onlyPlot.normalizedNoBlok) return;
    lastAutoSearchBlokRef.current = onlyPlot.normalizedNoBlok;
    setSelectedBlokKey(onlyPlot.normalizedNoBlok);
    leafletActionsRef.current?.panToAndZoom(onlyPlot.lat, onlyPlot.lng, 16);
  }, [searchQuery, filteredPlots]);

  // Perhitungan Balance Tebang berdasarkan angka luas program tebang yang dimasukkan
  const parsedProgramLuas = useMemo(() => {
    const normalized = programLuasInput.replace(',', '.').trim();
    if (!normalized) return null;
    const num = Number(normalized);
    if (!Number.isFinite(num) || num < 0) return null;
    return num;
  }, [programLuasInput]);

  const balanceHa =
    parsedProgramLuas !== null
      ? Number((parsedProgramLuas - statusSummary.selesai.luas).toFixed(2))
      : null;

  const statusDetailItems = [
    {
      label: 'Aktif 1–2 Hari',
      colorHex: '#16A34A',
      count: statusSummary.durasi_1_2_hari.count,
      luas: statusSummary.durasi_1_2_hari.luas,
    },
    {
      label: 'Aktif Hari ke-3',
      colorHex: '#F97316',
      count: statusSummary.durasi_hari_3.count,
      luas: statusSummary.durasi_hari_3.luas,
    },
    {
      label: 'Aktif > 3 Hari',
      colorHex: '#DC2626',
      count: statusSummary.durasi_lebih_3_hari.count,
      luas: statusSummary.durasi_lebih_3_hari.luas,
    },
    {
      label: 'Selesai Tebang',
      colorHex: '#000000',
      count: statusSummary.selesai.count,
      luas: statusSummary.selesai.luas,
    },
    {
      label: 'Belum Dijadwal',
      colorHex: '#9CA3AF',
      count: statusSummary.belum_jadwal.count,
      luas: statusSummary.belum_jadwal.luas,
    },
  ];

  const activeRouteForSelectedPlot =
    selectedPlot && activeRoute && activeRoute.targetBlokKey === selectedPlot.normalizedNoBlok
      ? activeRoute
      : null;

  return (
    <div className="space-y-2">
      {/* Header Peta Interaktif: Filter Semua/Aktif, Lacak Posisi Anda, dan Pencarian NO_BLOK */}
      <section className="rounded-2xl border-2 border-slate-900 bg-white p-2.5 sm:p-3.5 space-y-2">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base sm:text-xl font-extrabold text-slate-950">
              Peta Interaktif
            </h2>
            <span className="text-[11px] font-bold text-slate-600 hidden sm:inline">
              Citra Satelit ESRI World Imagery
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="inline-grid grid-cols-2 gap-1 rounded-xl border-2 border-slate-900 bg-slate-100 p-0.5 sm:p-1">
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className={`min-h-[36px] sm:min-h-[40px] rounded-lg px-2.5 sm:px-3 py-1 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                  viewMode === 'all'
                    ? 'bg-slate-950 text-white'
                    : 'text-slate-800 hover:bg-white'
                }`}
              >
                Semua ({statusSummary.totalCount})
              </button>

              <button
                type="button"
                onClick={() => setViewMode('active')}
                className={`min-h-[36px] sm:min-h-[40px] rounded-lg px-2.5 sm:px-3 py-1 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                  viewMode === 'active'
                    ? 'bg-slate-950 text-white'
                    : 'text-slate-800 hover:bg-white'
                }`}
              >
                Aktif ({statusSummary.activeCount})
              </button>
            </div>

            {!gpsEnabled ? (
              <button
                type="button"
                onClick={handleEnableGps}
                disabled={gpsLoading}
                className="min-h-[38px] sm:min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border-2 border-sky-800 bg-sky-700 px-3 py-1.5 text-xs sm:text-sm font-extrabold text-white hover:bg-sky-800 whitespace-nowrap cursor-pointer disabled:opacity-70"
              >
                <LocateFixed className="h-4 w-4 shrink-0" />
                <span>{gpsLoading ? 'Mencari Lokasi...' : 'Lacak Posisi Anda'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                {userLocation && (
                  <button
                    type="button"
                    onClick={handleToggleCompass180}
                    aria-pressed={compassFlipped180}
                    aria-label="Balikkan penunjuk arah 180 derajat"
                    title="Balikkan penunjuk arah 180°"
                    className={`min-h-[38px] sm:min-h-[42px] inline-flex items-center gap-1 rounded-xl border-2 px-2.5 py-1.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                      compassFlipped180
                        ? 'border-sky-800 bg-sky-700 text-white hover:bg-sky-800'
                        : 'border-slate-300 bg-white text-slate-800 hover:border-slate-900'
                    }`}
                  >
                    <RotateCw className="h-4 w-4 shrink-0" />
                    <span>180°</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDisableGps}
                  aria-label="Matikan Pelacakan Posisi"
                  title="Matikan Pelacakan Posisi"
                  className="min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px] inline-flex items-center justify-center rounded-xl border-2 border-slate-300 bg-white text-slate-800 hover:border-slate-900 cursor-pointer"
                >
                  <LocateOff className="h-4 w-4 shrink-0" />
                </button>
              </div>
            )}
          </div>
        </div>

        {gpsError && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-bold text-red-900">
            <span>{gpsError}</span>
            <div className="flex items-center gap-2 shrink-0">
              {typeof window !== 'undefined' && window.self !== window.top && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-red-800 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-red-900 whitespace-nowrap"
                >
                  <span>Buka Layar Penuh</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              )}
              <button
                type="button"
                onClick={clearGpsError}
                aria-label="Tutup pesan GPS"
                className="p-1 text-red-900 hover:bg-red-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Strip status ringkas */}
        <div className="flex overflow-x-auto gap-1.5 pb-0.5 sm:pb-0 sm:grid sm:grid-cols-5 sm:overflow-visible">
          {statusDetailItems.map((item) => (
            <div
              key={item.label}
              className="shrink-0 sm:shrink rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 sm:py-1.5 space-y-0.5"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-sm shrink-0 border border-black/15"
                  style={{ backgroundColor: item.colorHex }}
                />
                <span className="text-[11px] font-extrabold text-slate-900 whitespace-nowrap sm:truncate">
                  {item.label}
                </span>
              </div>
              <p className="font-mono-tabular text-[11px] font-bold text-slate-700 whitespace-nowrap">
                {item.count} petak · {formatHa(item.luas)} ha
              </p>
            </div>
          ))}
        </div>

        {/* Pencarian NO_BLOK / KTG / Varietas / Vendor */}
        <div className="relative w-full">
          <Search className="h-4 w-4 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari NO_BLOK (mis. 63 TU 44), KTG, varietas, vendor..."
            className="w-full min-h-[40px] sm:min-h-[44px] rounded-xl border-2 border-slate-900 bg-white pl-9 pr-3 py-1.5 text-sm font-bold text-slate-950 placeholder:text-slate-500 focus:border-emerald-700 focus:outline-none"
          />
        </div>
      </section>

      {/* Kanvas Peta Satelit ESRI World Imagery (Leaflet) */}
      <section
        data-no-pull-refresh={isMapFullscreen ? 'true' : undefined}
        className={
          isMapFullscreen
            ? 'fixed inset-0 z-[70] flex h-[100dvh] w-screen flex-col bg-white'
            : 'rounded-2xl border-2 border-slate-900 bg-white overflow-hidden flex flex-col'
        }
      >
        {isMapFullscreen && (
          <div className="border-b-2 border-slate-900 bg-white px-2.5 sm:px-3 py-2 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-grid grid-cols-2 gap-1 rounded-lg border-2 border-slate-900 bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('all')}
                  className={`min-h-[34px] rounded-md px-2 py-1 text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                    viewMode === 'all'
                      ? 'bg-slate-950 text-white'
                      : 'text-slate-800 hover:bg-white'
                  }`}
                >
                  Semua ({statusSummary.totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('active')}
                  className={`min-h-[34px] rounded-md px-2 py-1 text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                    viewMode === 'active'
                      ? 'bg-slate-950 text-white'
                      : 'text-slate-800 hover:bg-white'
                  }`}
                >
                  Aktif ({statusSummary.activeCount})
                </button>
              </div>

              {!gpsEnabled ? (
                <button
                  type="button"
                  onClick={handleEnableGps}
                  disabled={gpsLoading}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border-2 border-sky-800 bg-sky-700 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-sky-800 whitespace-nowrap cursor-pointer disabled:opacity-70"
                >
                  <LocateFixed className="h-3.5 w-3.5 shrink-0" />
                  <span>{gpsLoading ? 'Mencari...' : 'Lacak Posisi Anda'}</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  {userLocation && (
                    <button
                      type="button"
                      onClick={handleToggleCompass180}
                      aria-pressed={compassFlipped180}
                      aria-label="Balikkan penunjuk arah 180 derajat"
                      title="Balikkan penunjuk arah 180°"
                      className={`min-h-[36px] inline-flex items-center gap-1 rounded-lg border-2 px-2 py-1 text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                        compassFlipped180
                          ? 'border-sky-800 bg-sky-700 text-white hover:bg-sky-800'
                          : 'border-slate-300 bg-white text-slate-800 hover:border-slate-900'
                      }`}
                    >
                      <RotateCw className="h-3.5 w-3.5 shrink-0" />
                      <span>180°</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleDisableGps}
                    aria-label="Matikan Pelacakan Posisi"
                    title="Matikan Pelacakan Posisi"
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border-2 border-slate-300 bg-white text-slate-800 hover:border-slate-900 cursor-pointer"
                  >
                    <LocateOff className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-1 sm:flex-initial justify-end min-w-[180px]">
              <div className="relative flex-1 sm:w-56">
                <Search className="h-3.5 w-3.5 text-slate-600 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari NO_BLOK..."
                  className="w-full min-h-[36px] rounded-lg border-2 border-slate-900 bg-white pl-8 pr-3 py-1 text-xs font-bold text-slate-950 placeholder:text-slate-500 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsMapFullscreen(false)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-slate-950 px-3 py-1 text-xs font-extrabold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer shrink-0"
              >
                <Minimize2 className="h-3.5 w-3.5 shrink-0" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        )}

        <div
          data-no-pull-refresh="true"
          onPointerDown={() => {
            if (gpsEnabled) {
              requestCompassPermission();
            }
          }}
          className={
            isMapFullscreen
              ? 'relative isolate z-0 w-full flex-1 min-h-0'
              : 'relative isolate z-0 w-full h-[58dvh] min-h-[380px] sm:h-[600px]'
          }
        >
          <PetakLeafletMap
            initialViewport={viewportRef.current}
            hasInitializedViewport={hasInitializedViewportRef.current}
            filteredPlots={filteredPlots}
            selectedBlokKey={selectedBlokKey}
            suppressInitialFit={Boolean(
              focusedPetakNo || pendingFocusBlokKeyRef.current || selectedBlokKey
            )}
            gpsEnabled={gpsEnabled}
            userLocation={userLocation}
            userConeContainerRef={userConeContainerRef}
            initialConeDeg={targetHeadingRef.current}
            activeRoute={activeRoute}
            isMapFullscreen={isMapFullscreen}
            onMapReady={handleLeafletMapReady}
            onViewportChange={handleViewportChange}
            onSelectPlot={handleSelectPlot}
          />

          <button
            type="button"
            onClick={() => {
              if (!gpsEnabled) {
                handleEnableGps();
              } else {
                handleFocusUserLocation();
              }
            }}
            disabled={gpsLoading}
            aria-label={gpsEnabled ? 'Lokasi Saya' : 'Lacak Posisi Anda'}
            title={gpsEnabled ? 'Lokasi Saya' : 'Lacak Posisi Anda'}
            className="absolute right-[10px] bottom-[116px] z-[1100] h-[40px] w-[40px] inline-flex items-center justify-center rounded-[2px] bg-white shadow-[0_1px_4px_-1px_rgba(0,0,0,0.3)] hover:bg-slate-50 active:bg-slate-100 cursor-pointer disabled:opacity-70"
          >
            <LocateFixed
              className={`h-[20px] w-[20px] ${
                gpsLoading
                  ? 'text-sky-600 animate-pulse'
                  : gpsEnabled && userLocation
                    ? 'text-[#1A73E8]'
                    : 'text-[#666666]'
              }`}
            />
          </button>

          {!isMapFullscreen && (
            <button
              type="button"
              onClick={() => setIsMapFullscreen(true)}
              aria-label="Buka peta layar penuh"
              className="absolute top-3 right-3 z-[1100] min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white/95 px-3 py-1.5 text-xs font-extrabold text-slate-950 shadow-md hover:bg-white cursor-pointer"
            >
              <Maximize2 className="h-4 w-4 shrink-0" />
              <span>Layar Penuh</span>
            </button>
          )}
        </div>

        {/* Status pencarian atau kendala rute */}
        {routeLoading && !activeRoute && (
          <div className="border-t border-sky-800 bg-sky-50 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-sky-950">
              <Route className="h-3.5 w-3.5 text-sky-700 shrink-0 animate-pulse" />
              <span>
                Mencari rute jalan menuju {selectedPlot?.noBlok ?? 'petak'}...
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearRoute}
              className="min-h-[28px] inline-flex items-center gap-1 rounded-md border border-sky-300 bg-white px-2 py-0.5 text-[11px] font-extrabold text-sky-950 hover:bg-sky-100 cursor-pointer shrink-0"
            >
              <X className="h-3 w-3 shrink-0" />
              <span>Batal</span>
            </button>
          </div>
        )}

        {routeError && (
          <div className="border-t border-amber-700 bg-amber-50 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
            <p className="text-[11px] font-extrabold text-amber-950">{routeError}</p>
            <button
              type="button"
              onClick={handleClearRoute}
              aria-label="Tutup pesan rute"
              className="rounded-md p-1 text-amber-900 hover:bg-amber-100 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Bilah Inspektor Petak Terpilih di bawah peta */}
        {selectedPlot ? (
          <div className="border-t-2 border-slate-900 bg-slate-50 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-block h-3 w-3 rounded-sm shrink-0"
                    style={{ backgroundColor: selectedPlot.visual.colorHex }}
                  />
                  <h3 className="font-mono-tabular text-sm sm:text-base font-extrabold text-slate-950">
                    {selectedPlot.noBlok}
                  </h3>
                  <span className="text-[11px] sm:text-xs font-extrabold text-slate-700 tabular-nums">
                    {selectedPlot.luas.toFixed(2)} ha · KTG {selectedPlot.ktg || '-'} ·{' '}
                    {selectedPlot.varietas || '-'}
                  </span>
                </div>
                {isMapFullscreen && (
                  <button
                    type="button"
                    onClick={() => setSelectedBlokKey(null)}
                    aria-label="Tutup rincian petak"
                    className="rounded-md border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100 cursor-pointer sm:hidden"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] font-bold text-slate-700 font-mono-tabular">
                {selectedPlot.visual.badgeText}
              </p>
              {activeRouteForSelectedPlot && (
                <p className="text-[11px] sm:text-xs font-extrabold text-sky-900 font-mono-tabular flex flex-wrap items-center gap-1.5">
                  <Route className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                  <span>
                    Jarak ±{formatDistanceLabel(activeRouteForSelectedPlot.distanceMeters)}
                    {activeRouteForSelectedPlot.durationSeconds !== null
                      ? ` (${formatDurationLabel(activeRouteForSelectedPlot.durationSeconds)})`
                      : ''}
                  </span>
                  {routeLoading && (
                    <span className="text-[10px] font-bold text-sky-700">(Memperbarui...)</span>
                  )}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPlot.lat},${selectedPlot.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <Navigation className="h-3.5 w-3.5 shrink-0" />
                <span>Navigasi Google Maps</span>
              </a>

              {selectedPlot.visual.activeCount + selectedPlot.visual.completedCount > 0 &&
                onOpenPetakMonitoring && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMapFullscreen(false);
                      onOpenPetakMonitoring(selectedPlot.noBlok);
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border-2 border-slate-900 bg-white px-2.5 py-1 text-xs font-extrabold text-slate-950 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span>Detail Tebang</span>
                  </button>
                )}

              {userLocation ? (
                <button
                  type="button"
                  onClick={() => handleStartInAppRoute(selectedPlot)}
                  className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-extrabold text-white whitespace-nowrap cursor-pointer ${
                    activeRouteTargetKey === selectedPlot.normalizedNoBlok
                      ? 'bg-sky-900 ring-2 ring-sky-300'
                      : 'bg-sky-700 hover:bg-sky-800'
                  }`}
                >
                  <Route className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {activeRouteTargetKey === selectedPlot.normalizedNoBlok
                      ? 'Perbarui Rute'
                      : 'Rute dari Posisi Saya'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEnableGps}
                  disabled={gpsLoading}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-sky-800 whitespace-nowrap cursor-pointer disabled:opacity-70"
                >
                  <Route className="h-3.5 w-3.5 shrink-0" />
                  <span>{gpsLoading ? 'Mencari Lokasi GPS...' : 'Rute dari Posisi Saya'}</span>
                </button>
              )}

              {activeRoute && (
                <button
                  type="button"
                  onClick={handleClearRoute}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-extrabold text-sky-950 hover:bg-sky-100 whitespace-nowrap cursor-pointer"
                >
                  <X className="h-3.5 w-3.5 shrink-0" />
                  <span>Tutup Rute</span>
                </button>
              )}

              {isMapFullscreen && (
                <button
                  type="button"
                  onClick={() => setSelectedBlokKey(null)}
                  aria-label="Tutup rincian petak"
                  className="hidden sm:inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border-2 border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : activeRoute ? (
          <div className="border-t-2 border-slate-900 bg-sky-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-sky-950 font-mono-tabular">
              <Route className="h-3.5 w-3.5 text-sky-700 shrink-0" />
              <span>
                Rute ke {activeRoute.targetNoBlok} · Jarak ±{formatDistanceLabel(activeRoute.distanceMeters)}
                {activeRoute.durationSeconds !== null
                  ? ` (${formatDurationLabel(activeRoute.durationSeconds)})`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearRoute}
              className="min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-extrabold text-sky-950 hover:bg-sky-100 whitespace-nowrap cursor-pointer"
            >
              <X className="h-3.5 w-3.5 shrink-0" />
              <span>Tutup Rute</span>
            </button>
          </div>
        ) : (
          !isMapFullscreen && (
            <div className="border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-600">
              Ketuk titik petak di peta untuk melihat rincian luas, KTG, varietas, navigasi Google Maps, dan rute menuju lokasi.
            </div>
          )
        )}
      </section>

      {/* Ringkasan Paling Bawah (kompak): Total Petak, Sudah Ditebang & Kalkulator Balance Tebang */}
      <section className="rounded-xl border-2 border-slate-900 bg-white p-2.5 sm:p-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 items-stretch">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 flex flex-col justify-between gap-0.5">
            <span className="text-[11px] font-bold text-slate-600">Total Petak</span>
            <p className="font-mono-tabular text-xs sm:text-sm font-extrabold text-slate-950">
              {statusSummary.totalCount} · {formatHa(statusSummary.totalLuas)} ha
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 flex flex-col justify-between gap-0.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-sm bg-black shrink-0"
              />
              <span>Sudah Ditebang</span>
            </span>
            <p className="font-mono-tabular text-xs sm:text-sm font-extrabold text-slate-950">
              {statusSummary.selesai.count} · {formatHa(statusSummary.selesai.luas)} ha
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 flex flex-col justify-between gap-1">
            <label
              htmlFor="luas-program-tebang-input"
              className="text-[11px] font-extrabold text-slate-900"
            >
              Program Tebang (ha)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="luas-program-tebang-input"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={programLuasInput}
                onChange={(e) => setProgramLuasInput(e.target.value)}
                placeholder="150.00"
                className="w-full min-h-[32px] rounded-md border border-slate-900 bg-white px-2 py-1 font-mono-tabular text-xs font-extrabold text-slate-950 placeholder:font-sans placeholder:font-semibold placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
              />
              <span className="text-[11px] font-extrabold text-slate-700 shrink-0">ha</span>
            </div>
          </div>

          <div className="rounded-lg border-2 border-slate-900 bg-white px-2.5 py-2 flex flex-col justify-between gap-0.5">
            <span className="text-[11px] font-extrabold text-slate-700">Balance Tebang</span>
            {balanceHa === null ? (
              <p className="text-xs font-semibold text-slate-500">
                Isi luas program
              </p>
            ) : balanceHa > 0 ? (
              <p className="font-mono-tabular text-xs sm:text-sm font-extrabold text-amber-800">
                Sisa {formatHa(balanceHa)} ha
              </p>
            ) : balanceHa === 0 ? (
              <p className="font-mono-tabular text-xs sm:text-sm font-extrabold text-emerald-800">
                Tercapai (0,00 ha)
              </p>
            ) : (
              <p className="font-mono-tabular text-xs sm:text-sm font-extrabold text-blue-700">
                +{formatHa(Math.abs(balanceHa))} ha
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
