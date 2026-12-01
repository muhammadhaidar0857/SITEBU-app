import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  ExternalLink,
  LocateFixed,
  LocateOff,
  MapPin,
  Maximize2,
  Minimize2,
  RotateCw,
  Route,
  Search,
  X,
} from 'lucide-react';
import { DIVISI3_MAP_PLOTS, Divisi3MapPlot } from '../data/divisi3MapPlots';
import { AppGpsState } from '../hooks/useAppGps';
import { HarvestProgram } from '../types/harvest';
import {
  normalizeNoBlok,
  PlotDurationVisual,
  PlotMapDurationCategory,
  resolvePlotDurationVisual,
} from '../utils/utmConverter';

interface PetakMapViewProps {
  programs: HarvestProgram[];
  now: Date;
  appGps: AppGpsState;
  focusedPetakNo?: string | null;
  onFocusedPetakHandled?: () => void;
  onOpenPetakMonitoring?: (nomorPetak: string) => void;
}

type ViewFilterMode = 'all' | 'active';

interface EnrichedMapPlot extends Divisi3MapPlot {
  visual: PlotDurationVisual;
}

interface LatLngPoint {
  lat: number;
  lng: number;
}

interface ActiveRouteState {
  targetBlokKey: string;
  targetNoBlok: string;
  targetLat: number;
  targetLng: number;
  startConnector: [LatLngPoint, LatLngPoint] | null;
  coords: LatLngPoint[];
  endConnector: [LatLngPoint, LatLngPoint] | null;
  distanceMeters: number;
  durationSeconds: number | null;
  routeInstance: google.maps.routes.Route | null;
}

const DEFAULT_CENTER: LatLngPoint = { lat: -4.707, lng: 105.343 };
const DEFAULT_ZOOM = 13;
const TARGET_LUAS_STORAGE_KEY = 'sitebu_luas_program_tebang_ha';
const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const GMP_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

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

function extractLatLngPoint(pt: unknown): LatLngPoint | null {
  if (!pt || typeof pt !== 'object') return null;
  const candidate = pt as {
    lat?: number | (() => number);
    lng?: number | (() => number);
  };
  const lat = typeof candidate.lat === 'function' ? candidate.lat() : candidate.lat;
  const lng = typeof candidate.lng === 'function' ? candidate.lng() : candidate.lng;
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return null;
  }
  return { lat, lng };
}

const COMPASS_LABELS_ID = [
  'Utara',
  'Timur Laut',
  'Timur',
  'Tenggara',
  'Selatan',
  'Barat Daya',
  'Barat',
  'Barat Laut',
];

function normalizeHeadingDegrees(deg: number): number {
  return ((Math.round(deg) % 360) + 360) % 360;
}

function formatCompassDirection(deg: number): string {
  const normalized = normalizeHeadingDegrees(deg);
  const index = Math.round(normalized / 45) % 8;
  return `${COMPASS_LABELS_ID[index]} (${normalized}°)`;
}

function computeTiltCompensatedHeading(
  alpha: number,
  beta: number | null,
  gamma: number | null,
  screenAngle: number
): number {
  if (beta === null || gamma === null || Number.isNaN(beta) || Number.isNaN(gamma)) {
    return ((360 - alpha + screenAngle) % 360 + 360) % 360;
  }

  const degToRad = Math.PI / 180;
  const a = alpha * degToRad;
  const b = beta * degToRad;
  const g = gamma * degToRad;

  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cG = Math.cos(g);
  const sG = Math.sin(g);

  let east: number;
  let north: number;

  if (Math.abs(beta) <= 50) {
    east = -sA * cB;
    north = cA * cB;
  } else {
    const signB = beta >= 0 ? 1 : -1;
    east = (-cA * sG - sA * sB * cG) * signB;
    north = (-sA * sG + cA * sB * cG) * signB;
  }

  const heading = (Math.atan2(east, north) * 180) / Math.PI;
  return ((heading + screenAngle) % 360 + 360) % 360;
}

function isQuotaError(error: unknown): boolean {
  const errObj = error as { message?: string; status?: string; code?: string | number } | null;
  const msg = `${errObj?.message ?? ''} ${errObj?.status ?? ''} ${errObj?.code ?? ''} ${String(error ?? '')}`;
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('429')
  );
}

function buildBoundsLiteral(points: LatLngPoint[]): google.maps.LatLngBoundsLiteral | null {
  if (points.length === 0) return null;
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const pt of points) {
    if (pt.lat > north) north = pt.lat;
    if (pt.lat < south) south = pt.lat;
    if (pt.lng > east) east = pt.lng;
    if (pt.lng < west) west = pt.lng;
  }
  return { north, south, east, west };
}

interface PetakGoogleMapControllerProps {
  filteredPlots: EnrichedMapPlot[];
  selectedBlokKey: string | null;
  suppressInitialFit: boolean;
  gpsEnabled: boolean;
  userLocation: { lat: number; lng: number; accuracy: number } | null;
  activeRoute: ActiveRouteState | null;
  isMapFullscreen: boolean;
  onMapReady: (map: google.maps.Map | null) => void;
  onRoutesLibReady: (routesLib: google.maps.RoutesLibrary | null) => void;
  onSelectPlot: (blokKey: string) => void;
  userConeContainerRef: React.RefObject<HTMLDivElement | null>;
  initialConeDeg: number | null;
}

const PetakGoogleMapController: React.FC<PetakGoogleMapControllerProps> = ({
  filteredPlots,
  selectedBlokKey,
  suppressInitialFit,
  gpsEnabled,
  userLocation,
  activeRoute,
  isMapFullscreen,
  onMapReady,
  onRoutesLibReady,
  onSelectPlot,
  userConeContainerRef,
  initialConeDeg,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const plotsRef = useRef<EnrichedMapPlot[]>(filteredPlots);
  const selectedKeyRef = useRef<string | null>(selectedBlokKey);
  const overlayRef = useRef<google.maps.OverlayView | null>(null);
  const initialFitDoneRef = useRef(false);
  const userAccuracyCircleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    plotsRef.current = filteredPlots;
    overlayRef.current?.draw();
  }, [filteredPlots]);

  useEffect(() => {
    selectedKeyRef.current = selectedBlokKey;
    overlayRef.current?.draw();
  }, [selectedBlokKey]);

  useEffect(() => {
    onMapReady(map);
    return () => {
      onMapReady(null);
    };
  }, [map, onMapReady]);

  useEffect(() => {
    onRoutesLibReady(routesLib);
    return () => {
      onRoutesLibReady(null);
    };
  }, [routesLib, onRoutesLibReady]);

  // Sinkronkan ukuran Google Map ketika toggle layar penuh berubah
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.event) return;
    const rafId = window.requestAnimationFrame(() => {
      google.maps.event.trigger(map, 'resize');
    });
    const timerId = window.setTimeout(() => {
      google.maps.event.trigger(map, 'resize');
    }, 180);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [map, isMapFullscreen]);

  // Fit bounds awal saat seluruh petak dimuat pertama kali (lewati jika sedang fokus petak tertentu)
  useEffect(() => {
    if (!map || initialFitDoneRef.current || filteredPlots.length === 0) return;
    initialFitDoneRef.current = true;
    if (suppressInitialFit) return;
    const activeOnly = filteredPlots.filter((p) => p.visual.activeCount > 0);
    const targetGroup = activeOnly.length > 0 ? activeOnly : filteredPlots;
    const bounds = buildBoundsLiteral(targetGroup.map((p) => ({ lat: p.lat, lng: p.lng })));
    if (bounds) {
      map.fitBounds(bounds, 36);
      const currentZoom = map.getZoom();
      if (typeof currentZoom === 'number' && currentZoom > 15) {
        map.setZoom(15);
      }
    }
  }, [map, filteredPlots, suppressInitialFit]);

  // Overlay Canvas ringan untuk 958 titik petak (gambar langsung agar titik terkunci presisi tanpa bergeser)
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;

    const latLngCache = new Map<string, google.maps.LatLng>();
    const getCachedLatLng = (plot: EnrichedMapPlot) => {
      let cached = latLngCache.get(plot.normalizedNoBlok);
      if (!cached) {
        cached = new google.maps.LatLng(plot.lat, plot.lng);
        latLngCache.set(plot.normalizedNoBlok, cached);
      }
      return cached;
    };

    class PlotsCanvasOverlay extends google.maps.OverlayView {
      private canvas: HTMLCanvasElement | null = null;

      onAdd() {
        const canvas = document.createElement('canvas');
        canvas.style.position = 'absolute';
        canvas.style.pointerEvents = 'none';
        this.canvas = canvas;
        const panes = this.getPanes();
        panes?.overlayLayer.appendChild(canvas);
      }

      draw() {
        const canvas = this.canvas;
        const projection = this.getProjection();
        const bounds = map?.getBounds();
        if (!canvas || !projection || !bounds) return;

        const sw = projection.fromLatLngToDivPixel(bounds.getSouthWest());
        const ne = projection.fromLatLngToDivPixel(bounds.getNorthEast());
        if (!sw || !ne) return;

        const pad = 120;
        const left = Math.round(Math.min(sw.x, ne.x) - pad);
        const top = Math.round(Math.min(ne.y, sw.y) - pad);
        const cssWidth = Math.max(1, Math.round(Math.abs(ne.x - sw.x) + pad * 2));
        const cssHeight = Math.max(1, Math.round(Math.abs(sw.y - ne.y) + pad * 2));

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.style.left = `${left}px`;
        canvas.style.top = `${top}px`;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        const targetW = Math.round(cssWidth * dpr);
        const targetH = Math.round(cssHeight * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssWidth, cssHeight);

        const activeSelectedKey = selectedKeyRef.current;
        const currentPlots = plotsRef.current;

        // Gambar titik abu-abu terlebih dahulu agar petak aktif/selesai/terpilih selalu tampil paling atas
        for (let pass = 0; pass < 2; pass++) {
          for (const plot of currentPlots) {
            const isSelected = activeSelectedKey === plot.normalizedNoBlok;
            const isActive = plot.visual.activeCount > 0;
            const isCompleted = plot.visual.category === 'selesai';
            const isPriority = isSelected || isActive || isCompleted;

            if ((pass === 0 && isPriority) || (pass === 1 && !isPriority)) {
              continue;
            }

            const pt = projection.fromLatLngToDivPixel(getCachedLatLng(plot));
            if (!pt) continue;

            const x = pt.x - left;
            const y = pt.y - top;
            if (x < -20 || x > cssWidth + 20 || y < -20 || y > cssHeight + 20) {
              continue;
            }

            const radius = isSelected ? 11 : isActive ? 9 : isCompleted ? 7 : 6;
            const strokeColor = isSelected ? '#FACC15' : '#FFFFFF';
            const lineWidth = isSelected ? 3 : isActive || isCompleted ? 2 : 1.5;

            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.globalAlpha = isPriority ? 0.96 : 0.85;
            ctx.fillStyle = plot.visual.colorHex;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.lineWidth = lineWidth;
            ctx.strokeStyle = strokeColor;
            ctx.stroke();
          }
        }
      }

      onRemove() {
        if (this.canvas && this.canvas.parentElement) {
          this.canvas.parentElement.removeChild(this.canvas);
        }
        this.canvas = null;
      }
    }

    const overlay = new PlotsCanvasOverlay();
    overlay.setMap(map);
    overlayRef.current = overlay;

    const boundsListener = map.addListener('bounds_changed', () => {
      overlay.draw();
    });
    const zoomListener = map.addListener('zoom_changed', () => {
      overlay.draw();
    });

    const clickListener = map.addListener('click', (ev: google.maps.MapMouseEvent) => {
      const projection = overlay.getProjection();
      if (!ev.latLng || !projection) return;

      const clickPt = projection.fromLatLngToContainerPixel(ev.latLng);
      if (!clickPt) return;

      let nearestPlot: EnrichedMapPlot | null = null;
      let nearestDist = 28;

      for (const plot of plotsRef.current) {
        const pt = projection.fromLatLngToContainerPixel(getCachedLatLng(plot));
        if (!pt) continue;
        const dist = Math.hypot(clickPt.x - pt.x, clickPt.y - pt.y);
        if (dist <= nearestDist) {
          nearestDist = dist;
          nearestPlot = plot;
        }
      }

      if (nearestPlot) {
        onSelectPlot(nearestPlot.normalizedNoBlok);
      }
    });

    return () => {
      boundsListener.remove();
      zoomListener.remove();
      clickListener.remove();
      overlay.setMap(null);
      if (overlayRef.current === overlay) {
        overlayRef.current = null;
      }
    };
  }, [map, onSelectPlot]);

  // Lingkaran akurasi GPS pengguna
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;

    if (!gpsEnabled || !userLocation) {
      if (userAccuracyCircleRef.current) {
        userAccuracyCircleRef.current.setMap(null);
        userAccuracyCircleRef.current = null;
      }
      return;
    }

    const accuracyRadius = Math.min(Math.max(userLocation.accuracy, 10), 300);
    const center = { lat: userLocation.lat, lng: userLocation.lng };

    if (!userAccuracyCircleRef.current) {
      userAccuracyCircleRef.current = new google.maps.Circle({
        map,
        center,
        radius: accuracyRadius,
        strokeColor: '#0284C7',
        strokeOpacity: 0.85,
        strokeWeight: 1.5,
        fillColor: '#38BDF8',
        fillOpacity: 0.16,
        clickable: false,
        zIndex: 10,
      });
    } else {
      userAccuracyCircleRef.current.setCenter(center);
      userAccuracyCircleRef.current.setRadius(accuracyRadius);
    }
  }, [map, gpsEnabled, userLocation]);

  useEffect(() => {
    return () => {
      if (userAccuracyCircleRef.current) {
        userAccuracyCircleRef.current.setMap(null);
        userAccuracyCircleRef.current = null;
      }
    };
  }, []);

  // Gambar jalur rute Google Maps Roads-Only + garis titik-titik akses masuk petak
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps || !activeRoute) {
      return;
    }

    const createdPolylines: google.maps.Polyline[] = [];

    const drawDottedSegment = (pts: [LatLngPoint, LatLngPoint]) => {
      const whiteDots = new google.maps.Polyline({
        map,
        path: pts,
        strokeOpacity: 0,
        clickable: false,
        zIndex: 52,
        icons: [
          {
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              fillColor: '#FFFFFF',
              fillOpacity: 0.95,
              strokeOpacity: 0,
              scale: 4.2,
            },
            offset: '0',
            repeat: '12px',
          },
        ],
      });
      const blueDots = new google.maps.Polyline({
        map,
        path: pts,
        strokeOpacity: 0,
        clickable: false,
        zIndex: 53,
        icons: [
          {
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              fillColor: '#2563EB',
              fillOpacity: 1,
              strokeOpacity: 0,
              scale: 2.8,
            },
            offset: '0',
            repeat: '12px',
          },
        ],
      });
      createdPolylines.push(whiteDots, blueDots);
    };

    if (activeRoute.startConnector) {
      drawDottedSegment(activeRoute.startConnector);
    }

    if (activeRoute.routeInstance) {
      const casingPolylines = activeRoute.routeInstance.createPolylines({
        polylineOptions: {
          map,
          strokeColor: '#FFFFFF',
          strokeOpacity: 0.94,
          strokeWeight: 9,
          zIndex: 50,
          clickable: false,
        },
      });
      const mainPolylines = activeRoute.routeInstance.createPolylines({
        polylineOptions: {
          map,
          strokeColor: '#2563EB',
          strokeOpacity: 1,
          strokeWeight: 5.5,
          zIndex: 51,
          clickable: false,
        },
      });
      createdPolylines.push(...casingPolylines, ...mainPolylines);
    } else if (activeRoute.coords.length >= 2) {
      const casing = new google.maps.Polyline({
        map,
        path: activeRoute.coords,
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.94,
        strokeWeight: 9,
        zIndex: 50,
        clickable: false,
      });
      const main = new google.maps.Polyline({
        map,
        path: activeRoute.coords,
        strokeColor: '#2563EB',
        strokeOpacity: 1,
        strokeWeight: 5.5,
        zIndex: 51,
        clickable: false,
      });
      createdPolylines.push(casing, main);
    }

    if (activeRoute.endConnector) {
      drawDottedSegment(activeRoute.endConnector);
    }

    return () => {
      for (const poly of createdPolylines) {
        poly.setMap(null);
      }
    };
  }, [map, activeRoute]);

  const labeledPlots = useMemo(
    () =>
      filteredPlots.filter(
        (plot) => plot.visual.activeCount > 0 || plot.normalizedNoBlok === selectedBlokKey
      ),
    [filteredPlots, selectedBlokKey]
  );

  const roadEndPoint =
    activeRoute && activeRoute.endConnector && activeRoute.coords.length > 0
      ? activeRoute.coords[activeRoute.coords.length - 1]
      : null;

  return (
    <>
      {/* Label & target sentuh untuk petak aktif dan petak terpilih */}
      {labeledPlots.map((plot) => {
        const isSelected = selectedBlokKey === plot.normalizedNoBlok;
        return (
          <AdvancedMarker
            key={plot.normalizedNoBlok}
            position={{ lat: plot.lat, lng: plot.lng }}
            zIndex={isSelected ? 40 : 25}
            onClick={() => onSelectPlot(plot.normalizedNoBlok)}
          >
            <div className="relative h-0 w-0">
              <div
                aria-hidden="true"
                className="absolute -left-3.5 -top-3.5 h-7 w-7 rounded-full cursor-pointer"
              />
              <div className="sitebu-map-tooltip absolute bottom-3.5 left-1/2 -translate-x-1/2 cursor-pointer">
                {plot.noBlok} · {plot.luas.toFixed(2)} ha · {plot.visual.shortLabel}
              </div>
            </div>
          </AdvancedMarker>
        );
      })}

      {/* Marker belokan ujung jalan & titik merah tepat di koordinat petak tujuan rute */}
      {roadEndPoint && (
        <AdvancedMarker position={roadEndPoint} zIndex={58}>
          <div className="h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#2563EB] shadow pointer-events-none" />
        </AdvancedMarker>
      )}

      {activeRoute && (
        <AdvancedMarker
          position={{ lat: activeRoute.targetLat, lng: activeRoute.targetLng }}
          zIndex={62}
        >
          <div className="h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-white bg-[#DC2626] shadow-md pointer-events-none" />
        </AdvancedMarker>
      )}

      {/* Marker posisi GPS pengguna + sorotan arah pandangan 180° default 60fps */}
      {gpsEnabled && userLocation && (
        <AdvancedMarker
          position={{ lat: userLocation.lat, lng: userLocation.lng }}
          zIndex={100}
        >
          <div
            ref={userConeContainerRef}
            className="sitebu-user-heading-marker relative h-0 w-0"
          >
            <div className="sitebu-map-tooltip absolute bottom-4 left-1/2 -translate-x-1/2">
              Posisi Anda
            </div>
            <div className="relative h-[88px] w-[88px] -translate-x-1/2 -translate-y-1/2 pointer-events-none">
              <div
                data-heading-cone="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  transformOrigin: 'center center',
                  willChange: 'transform',
                  opacity: initialConeDeg !== null ? '1' : '0',
                  transform: `rotate(${initialConeDeg ?? 0}deg)`,
                }}
              >
                <svg
                  width="88"
                  height="88"
                  viewBox="0 0 88 88"
                  xmlns="http://www.w3.org/2000/svg"
                  style={{ display: 'block', overflow: 'visible' }}
                >
                  <defs>
                    <radialGradient id="sitebu-heading-grad" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="#0284C7" stopOpacity="0.62" />
                      <stop offset="65%" stopColor="#38BDF8" stopOpacity="0.24" />
                      <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <path
                    d="M 44 44 L 22 9 A 40 40 0 0 1 66 9 Z"
                    fill="url(#sitebu-heading-grad)"
                  />
                  <path
                    d="M 44 25 L 39 33 L 49 33 Z"
                    fill="#0284C7"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <svg
                width="88"
                height="88"
                viewBox="0 0 88 88"
                xmlns="http://www.w3.org/2000/svg"
                style={{ position: 'relative', display: 'block' }}
              >
                <circle cx="44" cy="44" r="10" fill="#ffffff" />
                <circle cx="44" cy="44" r="7.2" fill="#0284C7" />
              </svg>
            </div>
          </div>
        </AdvancedMarker>
      )}
    </>
  );
};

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
    enableGps,
    disableGps,
    clearGpsError,
  } = appGps;

  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewFilterMode>('all');
  const [selectedBlokKey, setSelectedBlokKey] = useState<string | null>(null);
  const [userHeading, setUserHeading] = useState<number | null>(null);
  const [compassFlipped180, setCompassFlipped180] = useState(true);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [routesLibReady, setRoutesLibReady] = useState(false);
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

  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const routesLibRef = useRef<google.maps.RoutesLibrary | null>(null);
  const userConeContainerRef = useRef<HTMLDivElement | null>(null);
  const hasCenteredUserRef = useRef(false);
  const suppressAutoUserCenterRef = useRef(Boolean(focusedPetakNo));
  const pendingFocusBlokKeyRef = useRef<string | null>(null);
  const compassFlipped180Ref = useRef(true);
  const rawHeadingRef = useRef<number | null>(null);
  const headingRef = useRef<number | null>(null);
  const targetHeadingRef = useRef<number | null>(null);
  const renderedAngleRef = useRef<number | null>(null);
  const relativeCompassOffsetRef = useRef<number | null>(null);
  const lastRelativeAlphaHeadingRef = useRef<number | null>(null);
  const lastGpsTravelHeadingRef = useRef<number | null>(null);
  const lastCompassUpdateMsRef = useRef<number>(0);
  const lastUiHeadingSyncMsRef = useRef<number>(0);
  const lastRouteOriginRef = useRef<{ lat: number; lng: number; targetKey: string } | null>(null);
  const routeRequestIdRef = useRef<number>(0);

  const handleMapReady = useCallback((map: google.maps.Map | null) => {
    mapInstanceRef.current = map;
    setMapReady(Boolean(map));
  }, []);

  const handleRoutesLibReady = useCallback((lib: google.maps.RoutesLibrary | null) => {
    routesLibRef.current = lib;
    setRoutesLibReady(Boolean(lib));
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
    setUserHeading(null);
    routeRequestIdRef.current += 1;
    setActiveRouteTargetKey(null);
    setActiveRoute(null);
    setRouteLoading(false);
    setRouteError(null);
    lastRouteOriginRef.current = null;
    rawHeadingRef.current = null;
    headingRef.current = null;
    targetHeadingRef.current = null;
    renderedAngleRef.current = null;
    relativeCompassOffsetRef.current = null;
    lastRelativeAlphaHeadingRef.current = null;
    lastGpsTravelHeadingRef.current = null;
    lastCompassUpdateMsRef.current = 0;
    lastUiHeadingSyncMsRef.current = 0;
  }, [disableGps]);

  const handleToggleCompass180 = useCallback(() => {
    setCompassFlipped180((prev) => {
      const next = !prev;
      compassFlipped180Ref.current = next;
      const offsetDeg = next ? 180 : 0;
      if (rawHeadingRef.current !== null) {
        const adjusted = (rawHeadingRef.current + offsetDeg) % 360;
        const normalized = normalizeHeadingDegrees(adjusted);
        targetHeadingRef.current = adjusted;
        headingRef.current = normalized;
        setUserHeading(normalized);
      } else if (targetHeadingRef.current !== null) {
        const adjusted = (targetHeadingRef.current + 180) % 360;
        const normalized = normalizeHeadingDegrees(adjusted);
        targetHeadingRef.current = adjusted;
        headingRef.current = normalized;
        setUserHeading(normalized);
      }
      return next;
    });
  }, []);

  const handleFocusUserLocation = () => {
    if (!userLocation || !mapInstanceRef.current) return;
    suppressAutoUserCenterRef.current = false;
    mapInstanceRef.current.panTo({ lat: userLocation.lat, lng: userLocation.lng });
    const currentZoom = mapInstanceRef.current.getZoom();
    if (typeof currentZoom !== 'number' || currentZoom < 16) {
      mapInstanceRef.current.setZoom(16);
    }
  };

  // Sinkronkan arah GPS (heading/speed) dari layanan GPS global aplikasi
  useEffect(() => {
    if (!gpsEnabled) {
      setUserHeading(null);
      rawHeadingRef.current = null;
      headingRef.current = null;
      targetHeadingRef.current = null;
      renderedAngleRef.current = null;
      return;
    }

    if (gpsHeading !== null) {
      const speedOk = gpsSpeed === null || gpsSpeed >= 0.5;
      if (speedOk) {
        lastGpsTravelHeadingRef.current = gpsHeading;
        if (lastRelativeAlphaHeadingRef.current !== null) {
          relativeCompassOffsetRef.current =
            (((gpsHeading - lastRelativeAlphaHeadingRef.current) % 360) + 360) % 360;
        }
      }
      if (Date.now() - lastCompassUpdateMsRef.current > 2000) {
        rawHeadingRef.current = gpsHeading;
        const offsetDeg = compassFlipped180Ref.current ? 180 : 0;
        const adjusted = (gpsHeading + offsetDeg) % 360;
        const normalized = normalizeHeadingDegrees(adjusted);
        targetHeadingRef.current = adjusted;
        headingRef.current = normalized;
        setUserHeading(normalized);
      }
    }
  }, [gpsEnabled, gpsHeading, gpsSpeed]);

  // Fokus otomatis sekali saat posisi GPS pertama kali ditemukan (kecuali sedang fokus ke petak tertentu dari Monitoring Petak)
  useEffect(() => {
    if (!gpsEnabled || !userLocation || !mapReady || !mapInstanceRef.current) {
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
    mapInstanceRef.current.panTo({ lat: userLocation.lat, lng: userLocation.lng });
    const currentZoom = mapInstanceRef.current.getZoom();
    if (typeof currentZoom !== 'number' || currentZoom < 15) {
      mapInstanceRef.current.setZoom(15);
    }
  }, [gpsEnabled, userLocation, mapReady, focusedPetakNo]);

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

  // Sensor kompas real-time 60fps dengan pilihan putar 180° (aktif secara default)
  useEffect(() => {
    if (!gpsEnabled || typeof window === 'undefined') return;

    let rafId: number | null = null;
    let absoluteSensorActive = false;
    let absoluteEventSeen = false;
    const mountedAt = Date.now();

    const pushHeadingUpdate = (rawDegrees: number) => {
      const cleanRaw = ((rawDegrees % 360) + 360) % 360;
      rawHeadingRef.current = cleanRaw;
      const offsetDeg = compassFlipped180Ref.current ? 180 : 0;
      const wrapped = (cleanRaw + offsetDeg) % 360;
      targetHeadingRef.current = wrapped;
      lastCompassUpdateMsRef.current = Date.now();

      const nowMs = Date.now();
      const rounded = normalizeHeadingDegrees(wrapped);
      const prev = headingRef.current;
      const diffFromUi =
        prev === null ? 999 : Math.abs((((rounded - prev) % 360) + 540) % 360 - 180);

      if (prev === null || (diffFromUi >= 1 && nowMs - lastUiHeadingSyncMsRef.current >= 60)) {
        headingRef.current = rounded;
        lastUiHeadingSyncMsRef.current = nowMs;
        setUserHeading(rounded);
      }
    };

    const tickConeAnimation = () => {
      const target = targetHeadingRef.current;
      const coneEl = userConeContainerRef.current?.querySelector<HTMLDivElement>(
        '[data-heading-cone="true"]'
      );

      if (target !== null && coneEl) {
        if (renderedAngleRef.current === null) {
          renderedAngleRef.current = target;
        } else {
          const shortestDelta = (((target - renderedAngleRef.current) % 360) + 540) % 360 - 180;
          renderedAngleRef.current += shortestDelta * 0.65;
        }
        coneEl.style.opacity = '1';
        coneEl.style.transform = `rotate(${renderedAngleRef.current.toFixed(1)}deg)`;
      } else if (coneEl && target === null) {
        coneEl.style.opacity = '0';
      }

      rafId = window.requestAnimationFrame(tickConeAnimation);
    };

    rafId = window.requestAnimationFrame(tickConeAnimation);

    // Prioritas 1: AbsoluteOrientationSensor (Chrome Android 60Hz fused magnetometer)
    let orientationSensor: {
      quaternion?: number[];
      populateMatrix?: (targetMatrix: Float32Array | number[]) => void;
      addEventListener: (name: string, fn: () => void) => void;
      start: () => void;
      stop: () => void;
    } | null = null;

    const GlobalWindow = window as unknown as {
      AbsoluteOrientationSensor?: new (opts?: {
        frequency?: number;
        referenceFrame?: 'device' | 'screen';
      }) => {
        quaternion?: number[];
        populateMatrix?: (targetMatrix: Float32Array | number[]) => void;
        addEventListener: (name: string, fn: () => void) => void;
        start: () => void;
        stop: () => void;
      };
    };

    const matrixBuffer = new Float32Array(16);
    if (typeof GlobalWindow.AbsoluteOrientationSensor === 'function') {
      try {
        orientationSensor = new GlobalWindow.AbsoluteOrientationSensor({
          frequency: 60,
          referenceFrame: 'screen',
        });
        orientationSensor.addEventListener('reading', () => {
          if (!orientationSensor) return;
          let r12: number;
          let r22: number;
          let r13: number;
          let r23: number;
          let r33: number;

          if (typeof orientationSensor.populateMatrix === 'function') {
            orientationSensor.populateMatrix(matrixBuffer);
            r12 = matrixBuffer[4];
            r22 = matrixBuffer[5];
            r13 = matrixBuffer[8];
            r23 = matrixBuffer[9];
            r33 = matrixBuffer[10];
          } else {
            const q = orientationSensor.quaternion;
            if (!q || q.length < 4) return;
            const [qx, qy, qz, qw] = q;
            r12 = 2 * (qx * qy - qw * qz);
            r22 = 1 - 2 * (qx * qx + qz * qz);
            r13 = 2 * (qx * qz + qw * qy);
            r23 = 2 * (qy * qz - qw * qx);
            r33 = 1 - 2 * (qx * qx + qy * qy);
          }

          absoluteSensorActive = true;
          const headingRad =
            Math.abs(r33) >= 0.64 ? Math.atan2(r12, r22) : Math.atan2(-r13, -r23);
          const deg = (headingRad * 180) / Math.PI;
          pushHeadingUpdate(deg);
        });
        orientationSensor.addEventListener('error', () => {
          absoluteSensorActive = false;
        });
        orientationSensor.start();
      } catch {
        orientationSensor = null;
      }
    }

    const handleOrientation = (event: Event) => {
      if (absoluteSensorActive) return;

      const ev = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
      const screenAngle =
        typeof window.screen?.orientation?.angle === 'number' ? window.screen.orientation.angle : 0;

      if (typeof ev.webkitCompassHeading === 'number' && !Number.isNaN(ev.webkitCompassHeading)) {
        absoluteEventSeen = true;
        pushHeadingUpdate(ev.webkitCompassHeading + screenAngle);
        return;
      }

      const isAbsoluteEvent = ev.type === 'deviceorientationabsolute' || ev.absolute === true;
      if (isAbsoluteEvent) {
        absoluteEventSeen = true;
        if (ev.alpha !== null && !Number.isNaN(ev.alpha)) {
          const heading = computeTiltCompensatedHeading(ev.alpha, ev.beta, ev.gamma, screenAngle);
          pushHeadingUpdate(heading);
        }
        return;
      }

      if (absoluteEventSeen || ev.alpha === null || Number.isNaN(ev.alpha)) return;
      if (Date.now() - mountedAt < 150) return;

      const relHeading = computeTiltCompensatedHeading(ev.alpha, ev.beta, ev.gamma, screenAngle);
      lastRelativeAlphaHeadingRef.current = relHeading;

      if (
        relativeCompassOffsetRef.current === null &&
        lastGpsTravelHeadingRef.current !== null
      ) {
        relativeCompassOffsetRef.current =
          (((lastGpsTravelHeadingRef.current - relHeading) % 360) + 360) % 360;
      }

      const offset = relativeCompassOffsetRef.current ?? 0;
      pushHeadingUpdate(relHeading + offset);
    };

    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    window.addEventListener('deviceorientation', handleOrientation, true);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      try {
        orientationSensor?.stop();
      } catch {
        // Abaikan error stop sensor
      }
      window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [gpsEnabled]);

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

  // Hitung rute jalan resmi Google Maps melalui Route.computeRoutes (resilien di laptop & HP)
  const fetchGoogleRoadRoute = async (
    originLat: number,
    originLng: number,
    plot: EnrichedMapPlot,
    shouldFitBounds: boolean
  ) => {
    const routesLib = routesLibRef.current;
    if (!routesLib) {
      setRouteLoading(true);
      setRouteError(null);
      return;
    }

    const reqId = ++routeRequestIdRef.current;
    lastRouteOriginRef.current = {
      lat: originLat,
      lng: originLng,
      targetKey: plot.normalizedNoBlok,
    };
    setRouteLoading(true);
    setRouteError(null);

    interface ComputedModeResult {
      routeInstance: google.maps.routes.Route | null;
      roadCoords: LatLngPoint[];
      distanceMeters: number;
      durationSeconds: number | null;
      endGap: number;
    }

    const requestMode = async (
      travelMode: google.maps.TravelModeString
    ): Promise<ComputedModeResult | null> => {
      const response = await routesLib.Route.computeRoutes({
        origin: { lat: originLat, lng: originLng },
        destination: { lat: plot.lat, lng: plot.lng },
        travelMode,
        polylineQuality: 'HIGH_QUALITY',
        fields: ['path', 'distanceMeters', 'durationMillis'],
        internalUsageAttributionIds: GMP_ATTRIBUTION_IDS,
      });

      const bestRoute = response?.routes?.[0];
      const rawPath = bestRoute?.path;
      if (!bestRoute || !Array.isArray(rawPath) || rawPath.length < 2) {
        return null;
      }

      const roadCoords: LatLngPoint[] = [];
      for (const pt of rawPath) {
        const extracted = extractLatLngPoint(pt);
        if (extracted) roadCoords.push(extracted);
      }
      if (roadCoords.length < 2) {
        return null;
      }

      const roadEnd = roadCoords[roadCoords.length - 1];
      const endGap = calculateDistanceMeters(roadEnd.lat, roadEnd.lng, plot.lat, plot.lng);
      return {
        routeInstance: bestRoute,
        roadCoords,
        distanceMeters: Math.round(bestRoute.distanceMeters ?? 0),
        durationSeconds:
          typeof bestRoute.durationMillis === 'number' && Number.isFinite(bestRoute.durationMillis)
            ? Math.round(bestRoute.durationMillis / 1000)
            : null,
        endGap,
      };
    };

    const requestDirectionsFallback = async (): Promise<ComputedModeResult | null> => {
      if (typeof google === 'undefined' || !google.maps?.DirectionsService) return null;
      const service = new google.maps.DirectionsService();
      const result = await service.route({
        origin: { lat: originLat, lng: originLng },
        destination: { lat: plot.lat, lng: plot.lng },
        travelMode: google.maps.TravelMode.DRIVING,
      });
      const route = result?.routes?.[0];
      const overview = route?.overview_path;
      if (!route || !Array.isArray(overview) || overview.length < 2) return null;

      const roadCoords: LatLngPoint[] = [];
      for (const pt of overview) {
        const extracted = extractLatLngPoint(pt);
        if (extracted) roadCoords.push(extracted);
      }
      if (roadCoords.length < 2) return null;

      const legs = route.legs ?? [];
      const totalMeters = legs.reduce((sum, leg) => sum + (leg.distance?.value ?? 0), 0);
      const totalSeconds = legs.reduce((sum, leg) => sum + (leg.duration?.value ?? 0), 0);
      const roadEnd = roadCoords[roadCoords.length - 1];
      return {
        routeInstance: null,
        roadCoords,
        distanceMeters: Math.round(totalMeters),
        durationSeconds: totalSeconds > 0 ? Math.round(totalSeconds) : null,
        endGap: calculateDistanceMeters(roadEnd.lat, roadEnd.lng, plot.lat, plot.lng),
      };
    };

    try {
      let chosen: ComputedModeResult | null = null;
      let lastRouteErr: unknown = null;

      try {
        chosen = await requestMode('DRIVING');
      } catch (drivingErr) {
        if (isQuotaError(drivingErr)) throw drivingErr;
        lastRouteErr = drivingErr;
      }
      if (reqId !== routeRequestIdRef.current) return;

      // Jika jalur mobil tidak tersedia atau berakhir jauh dari petak, cek jalur motor (TWO_WHEELER)
      if (!chosen || chosen.endGap > 120) {
        try {
          const twoWheelerResult = await requestMode('TWO_WHEELER');
          if (reqId !== routeRequestIdRef.current) return;
          if (twoWheelerResult && (!chosen || twoWheelerResult.endGap + 35 < chosen.endGap)) {
            chosen = twoWheelerResult;
          }
        } catch (fallbackErr) {
          if (isQuotaError(fallbackErr)) throw fallbackErr;
          lastRouteErr = lastRouteErr ?? fallbackErr;
        }
      }

      if (!chosen) {
        try {
          const walkingResult = await requestMode('WALKING');
          if (reqId !== routeRequestIdRef.current) return;
          if (walkingResult) {
            chosen = walkingResult;
          }
        } catch (walkErr) {
          if (isQuotaError(walkErr)) throw walkErr;
          lastRouteErr = lastRouteErr ?? walkErr;
        }
      }

      if (!chosen) {
        try {
          const legacyResult = await requestDirectionsFallback();
          if (reqId !== routeRequestIdRef.current) return;
          if (legacyResult) {
            chosen = legacyResult;
          }
        } catch (legacyErr) {
          if (isQuotaError(legacyErr)) throw legacyErr;
          lastRouteErr = lastRouteErr ?? legacyErr;
        }
      }

      if (reqId !== routeRequestIdRef.current) return;

      if (!chosen || chosen.roadCoords.length < 2) {
        if (lastRouteErr) {
          console.warn('Google Maps Route.computeRoutes gagal:', lastRouteErr);
        }
        setActiveRoute(null);
        const directDistance = calculateDistanceMeters(originLat, originLng, plot.lat, plot.lng);
        if (directDistance > 150_000) {
          setRouteError(
            'Lokasi perangkat/laptop terdeteksi terlalu jauh (>150 km) dari area kebun (kemungkinan karena lokasi IP/Wi-Fi/VPN), sehingga rute darat Google Maps tidak tersedia.'
          );
        } else {
          setRouteError(
            'Jalur jalan Google Maps tidak tersedia ke lokasi ini. Pastikan koneksi internet aktif atau coba beberapa saat lagi.'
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
        routeInstance: chosen.routeInstance,
      });
      setRouteError(null);

      if (shouldFitBounds && mapInstanceRef.current) {
        const bounds = buildBoundsLiteral([
          { lat: originLat, lng: originLng },
          ...chosen.roadCoords,
          { lat: plot.lat, lng: plot.lng },
        ]);
        if (bounds) {
          mapInstanceRef.current.fitBounds(bounds, 52);
        }
      }
    } catch (err) {
      if (reqId !== routeRequestIdRef.current) return;
      if (isQuotaError(err) && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setActiveRoute(null);
      setRouteError(
        'Jalur jalan Google Maps gagal dimuat. Pastikan koneksi internet aktif atau coba beberapa saat lagi.'
      );
    } finally {
      if (reqId === routeRequestIdRef.current) {
        setRouteLoading(false);
      }
    }
  };

  // Hitung rute jalan resmi Google Maps langsung di dalam aplikasi SITEBU
  const handleStartInAppRoute = (plot: EnrichedMapPlot) => {
    if (!gpsEnabled || !userLocation) return;
    lastRouteOriginRef.current = null;
    setActiveRouteTargetKey(plot.normalizedNoBlok);
    void fetchGoogleRoadRoute(userLocation.lat, userLocation.lng, plot, true);
  };

  const handleClearRoute = () => {
    routeRequestIdRef.current += 1;
    setActiveRouteTargetKey(null);
    setActiveRoute(null);
    setRouteLoading(false);
    setRouteError(null);
    lastRouteOriginRef.current = null;
  };

  // Perbarui jalur rute otomatis saat routesLib siap atau GPS berpindah >= 60 meter
  useEffect(() => {
    if (!activeRouteTargetKey || !gpsEnabled || !userLocation) {
      routeRequestIdRef.current += 1;
      setActiveRoute(null);
      setRouteLoading(false);
      setRouteError(null);
      lastRouteOriginRef.current = null;
      return;
    }

    if (!routesLibReady) {
      setRouteLoading(true);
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

    void fetchGoogleRoadRoute(userLocation.lat, userLocation.lng, targetPlot, !prevOrigin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRouteTargetKey, gpsEnabled, userLocation, enrichedPlots, routesLibReady]);

  // Tangani permintaan fokus dari Detail Petak di Monitoring Petak (tunggu sampai Google Map siap)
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

    if (mapReady && mapInstanceRef.current) {
      mapInstanceRef.current.panTo({ lat: matched.lat, lng: matched.lng });
      mapInstanceRef.current.setZoom(16);
      pendingFocusBlokKeyRef.current = null;
      onFocusedPetakHandled?.();
    } else {
      pendingFocusBlokKeyRef.current = matched.normalizedNoBlok;
    }
  }, [focusedPetakNo, enrichedPlots, mapReady, onFocusedPetakHandled]);

  // Terapkan fokus petak yang tertunda begitu instance peta Google Maps selesai dimuat
  useEffect(() => {
    if (!mapReady || !mapInstanceRef.current || !pendingFocusBlokKeyRef.current) return;
    const pendingKey = pendingFocusBlokKeyRef.current;
    const matched = enrichedPlots.find((p) => p.normalizedNoBlok === pendingKey);
    if (matched) {
      suppressAutoUserCenterRef.current = true;
      hasCenteredUserRef.current = true;
      setViewMode('all');
      setSearchQuery('');
      setSelectedBlokKey(matched.normalizedNoBlok);
      mapInstanceRef.current.panTo({ lat: matched.lat, lng: matched.lng });
      mapInstanceRef.current.setZoom(16);
    }
    pendingFocusBlokKeyRef.current = null;
    onFocusedPetakHandled?.();
  }, [mapReady, enrichedPlots, onFocusedPetakHandled]);

  // Otomatis fokus ke petak saat pencarian menyaring tepat 1 petak
  useEffect(() => {
    if (!searchQuery.trim() || filteredPlots.length !== 1) return;
    const onlyPlot = filteredPlots[0];
    setSelectedBlokKey(onlyPlot.normalizedNoBlok);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.panTo({ lat: onlyPlot.lat, lng: onlyPlot.lng });
      mapInstanceRef.current.setZoom(16);
    }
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
      sublabel: 'Hijau',
      colorHex: '#16A34A',
      count: statusSummary.durasi_1_2_hari.count,
      luas: statusSummary.durasi_1_2_hari.luas,
    },
    {
      label: 'Aktif Hari ke-3',
      sublabel: 'Oranye',
      colorHex: '#F97316',
      count: statusSummary.durasi_hari_3.count,
      luas: statusSummary.durasi_hari_3.luas,
    },
    {
      label: 'Aktif > 3 Hari',
      sublabel: 'Merah',
      colorHex: '#DC2626',
      count: statusSummary.durasi_lebih_3_hari.count,
      luas: statusSummary.durasi_lebih_3_hari.luas,
    },
    {
      label: 'Selesai Tebang',
      sublabel: 'Hitam',
      colorHex: '#000000',
      count: statusSummary.selesai.count,
      luas: statusSummary.selesai.luas,
    },
    {
      label: 'Belum Dijadwal',
      sublabel: 'Abu-abu',
      colorHex: '#9CA3AF',
      count: statusSummary.belum_jadwal.count,
      luas: statusSummary.belum_jadwal.luas,
    },
  ];

  const initialConeDeg = targetHeadingRef.current ?? headingRef.current;
  const activeRouteForSelectedPlot =
    selectedPlot && activeRoute && activeRoute.targetBlokKey === selectedPlot.normalizedNoBlok
      ? activeRoute
      : null;

  return (
    <div className="space-y-2">
      {/* Header Peta Interaktif yang ringkas agar peta di HP langsung tampil luas seperti aplikasi peta */}
      <section className="rounded-2xl border-2 border-slate-900 bg-white p-2.5 sm:p-3.5 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-base sm:text-xl font-extrabold text-slate-950">
            Peta Interaktif
          </h2>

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
                className="min-h-[38px] sm:min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border-2 border-sky-800 bg-sky-700 px-3 py-1.5 text-xs sm:text-sm font-extrabold text-white hover:bg-sky-800 whitespace-nowrap cursor-pointer"
              >
                <LocateFixed className="h-4 w-4 shrink-0" />
                <span>Hidupkan GPS</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                {userLocation && userHeading !== null && (
                  <div className="inline-flex items-center gap-1">
                    <div className="min-h-[38px] sm:min-h-[42px] inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] sm:text-xs font-extrabold text-sky-950 whitespace-nowrap">
                      <Compass className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-sky-700 shrink-0" />
                      <span>Arah: {formatCompassDirection(userHeading)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleCompass180}
                      aria-pressed={compassFlipped180}
                      title="Putar arah pandangan 180 derajat"
                      className={`min-h-[38px] sm:min-h-[42px] inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] sm:text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                        compassFlipped180
                          ? 'border-sky-800 bg-sky-700 text-white hover:bg-sky-800'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <RotateCw className="h-3.5 w-3.5 shrink-0" />
                      <span>180°</span>
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleDisableGps}
                  aria-label="Matikan GPS"
                  title="Matikan GPS"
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

        {/* Strip status ringkas (scroll horizontal di HP agar peta ringan & langsung tampak luas) */}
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

        {/* Pencarian NO_BLOK / Varietas / Vendor */}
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

      {/* Kanvas Google Maps (mendukung tampilan normal & layar penuh) */}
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
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border-2 border-sky-800 bg-sky-700 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-sky-800 whitespace-nowrap cursor-pointer"
                >
                  <LocateFixed className="h-3.5 w-3.5 shrink-0" />
                  <span>Hidupkan GPS</span>
                </button>
              ) : (
                <>
                  {userLocation && userHeading !== null && (
                    <div className="inline-flex items-center gap-1">
                      <div className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-extrabold text-sky-950 whitespace-nowrap">
                        <Compass className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                        <span>{formatCompassDirection(userHeading)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleCompass180}
                        aria-pressed={compassFlipped180}
                        title="Putar arah pandangan 180 derajat"
                        className={`min-h-[36px] inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                          compassFlipped180
                            ? 'border-sky-800 bg-sky-700 text-white hover:bg-sky-800'
                            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        <RotateCw className="h-3 w-3 shrink-0" />
                        <span>180°</span>
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleDisableGps}
                    aria-label="Matikan GPS"
                    title="Matikan GPS"
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border-2 border-slate-300 bg-white text-slate-800 hover:border-slate-900 cursor-pointer"
                  >
                    <LocateOff className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </>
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
          className={
            isMapFullscreen
              ? 'relative isolate z-0 w-full flex-1 min-h-0'
              : 'relative isolate z-0 w-full h-[58dvh] min-h-[380px] sm:h-[600px]'
          }
        >
          {GOOGLE_MAPS_API_KEY ? (
            <APIProvider
              apiKey={GOOGLE_MAPS_API_KEY}
              language="id"
              region="ID"
              libraries={['marker', 'routes']}
            >
              <GoogleMap
                defaultCenter={DEFAULT_CENTER}
                defaultZoom={DEFAULT_ZOOM}
                mapTypeId="satellite"
                mapId="DEMO_MAP_ID"
                gestureHandling="greedy"
                clickableIcons={false}
                cameraControl={false}
                streetViewControl={false}
                fullscreenControl={false}
                mapTypeControl={false}
                zoomControl={true}
                style={{ width: '100%', height: '100%' }}
                internalUsageAttributionIds={GMP_ATTRIBUTION_IDS}
              >
                <PetakGoogleMapController
                  filteredPlots={filteredPlots}
                  selectedBlokKey={selectedBlokKey}
                  suppressInitialFit={Boolean(
                    focusedPetakNo || pendingFocusBlokKeyRef.current || selectedBlokKey
                  )}
                  gpsEnabled={gpsEnabled}
                  userLocation={userLocation}
                  activeRoute={activeRoute}
                  isMapFullscreen={isMapFullscreen}
                  onMapReady={handleMapReady}
                  onRoutesLibReady={handleRoutesLibReady}
                  onSelectPlot={handleSelectPlot}
                  userConeContainerRef={userConeContainerRef}
                  initialConeDeg={initialConeDeg}
                />
              </GoogleMap>
            </APIProvider>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-slate-100 p-6 text-center text-sm font-bold text-slate-700">
              Kunci API Google Maps belum dikonfigurasi pada environment.
            </div>
          )}

          {GOOGLE_MAPS_API_KEY && (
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
              aria-label={gpsEnabled ? 'Lokasi Saya' : 'Hidupkan GPS'}
              title={gpsEnabled ? 'Lokasi Saya' : 'Hidupkan GPS'}
              className="absolute right-[10px] bottom-[116px] z-20 h-[40px] w-[40px] inline-flex items-center justify-center rounded-[2px] bg-white shadow-[0_1px_4px_-1px_rgba(0,0,0,0.3)] hover:bg-slate-50 active:bg-slate-100 cursor-pointer disabled:opacity-70"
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
          )}

          {!isMapFullscreen && (
            <button
              type="button"
              onClick={() => setIsMapFullscreen(true)}
              aria-label="Buka peta layar penuh"
              className="absolute top-3 right-3 z-20 min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white/95 px-3 py-1.5 text-xs font-extrabold text-slate-950 shadow-md hover:bg-white cursor-pointer"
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

        {/* Bilah Inspektor Petak Terpilih di bawah peta (detail jarak & perkiraan waktu rute tampil di sini) */}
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
                    {selectedPlot.luas.toFixed(2)} ha · KTG {selectedPlot.ktg || '-'} · {selectedPlot.varietas || '-'}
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
              Ketuk titik petak di peta untuk melihat rincian luas, KTG, varietas, dan rute menuju lokasi.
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
