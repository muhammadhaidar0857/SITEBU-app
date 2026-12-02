import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ActiveMapActions,
  ActiveRouteState,
  EnrichedMapPlot,
  LatLngPoint,
  MapCameraState,
} from '../types/map';

interface PetakLeafletMapProps {
  initialViewport: MapCameraState;
  hasInitializedViewport: boolean;
  filteredPlots: EnrichedMapPlot[];
  selectedBlokKey: string | null;
  suppressInitialFit: boolean;
  gpsEnabled: boolean;
  userLocation: { lat: number; lng: number; accuracy: number } | null;
  userConeContainerRef: React.MutableRefObject<HTMLDivElement | null>;
  initialConeDeg: number | null;
  activeRoute: ActiveRouteState | null;
  isMapFullscreen: boolean;
  onMapReady: (actions: ActiveMapActions | null) => void;
  onViewportChange: (viewport: MapCameraState) => void;
  onSelectPlot: (blokKey: string) => void;
}

const ESRI_SATELLITE_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_ATTRIBUTION =
  'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics, GIS User Community';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildLeafletBounds(points: LatLngPoint[]): L.LatLngBounds | null {
  if (points.length === 0) return null;
  const latLngs = points.map((p) => L.latLng(p.lat, p.lng));
  return L.latLngBounds(latLngs);
}

function getPlotMarkerOptions(
  plot: EnrichedMapPlot,
  isSelected: boolean
): {
  radius: number;
  color: string;
  weight: number;
  opacity: number;
  fillColor: string;
  fillOpacity: number;
} {
  const isActive = plot.visual.activeCount > 0;
  const isCompleted = plot.visual.category === 'selesai';
  const isPriority = isSelected || isActive || isCompleted;

  return {
    radius: isSelected ? 11 : isActive ? 9 : isCompleted ? 7 : 6,
    color: isSelected ? '#FACC15' : '#FFFFFF',
    weight: isSelected ? 3 : isActive || isCompleted ? 2 : 1.5,
    opacity: 1,
    fillColor: plot.visual.colorHex,
    fillOpacity: isPriority ? 0.96 : 0.85,
  };
}

export const PetakLeafletMap: React.FC<PetakLeafletMapProps> = ({
  initialViewport,
  hasInitializedViewport,
  filteredPlots,
  selectedBlokKey,
  suppressInitialFit,
  gpsEnabled,
  userLocation,
  userConeContainerRef,
  initialConeDeg,
  activeRoute,
  isMapFullscreen,
  onMapReady,
  onViewportChange,
  onSelectPlot,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const plotsCanvasRendererRef = useRef<L.Canvas | null>(null);
  const plotsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const plotMarkersMapRef = useRef<Map<string, { marker: L.CircleMarker; plot: EnrichedMapPlot }>>(
    new Map()
  );
  const labelsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const userAccuracyCircleRef = useRef<L.Circle | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);

  const plotsRef = useRef<EnrichedMapPlot[]>(filteredPlots);
  const selectedKeyRef = useRef<string | null>(selectedBlokKey);
  const prevSelectedKeyRef = useRef<string | null>(selectedBlokKey);
  const onSelectPlotRef = useRef(onSelectPlot);
  const onViewportChangeRef = useRef(onViewportChange);
  const initialFitDoneRef = useRef(hasInitializedViewport);
  const initialConeDegRef = useRef<number | null>(initialConeDeg);

  plotsRef.current = filteredPlots;
  selectedKeyRef.current = selectedBlokKey;
  onSelectPlotRef.current = onSelectPlot;
  onViewportChangeRef.current = onViewportChange;
  initialConeDegRef.current = initialConeDeg;

  // Inisialisasi peta Leaflet dengan citra satelit ESRI World Imagery (100% gratis)
  // dan renderer L.canvas() bawaan Leaflet agar posisi titik terkunci presisi saat zoom
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [initialViewport.center.lat, initialViewport.center.lng],
      zoom: initialViewport.zoom,
      minZoom: 5,
      maxZoom: 19,
      zoomControl: false,
      attributionControl: true,
    });
    mapRef.current = map;

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const tileLayer = L.tileLayer(ESRI_SATELLITE_TILE_URL, {
      attribution: ESRI_ATTRIBUTION,
      maxNativeZoom: 18,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current = tileLayer;

    const plotsRenderer = L.canvas({ padding: 0.5, tolerance: 16 });
    plotsRenderer.addTo(map);
    plotsCanvasRendererRef.current = plotsRenderer;

    const plotsGroup = L.layerGroup().addTo(map);
    plotsLayerGroupRef.current = plotsGroup;

    const labelsGroup = L.layerGroup().addTo(map);
    labelsLayerGroupRef.current = labelsGroup;

    const routeGroup = L.layerGroup().addTo(map);
    routeLayerGroupRef.current = routeGroup;

    const syncViewport = () => {
      const c = map.getCenter();
      onViewportChangeRef.current({
        center: { lat: c.lat, lng: c.lng },
        zoom: map.getZoom(),
      });
    };

    map.on('moveend', syncViewport);
    map.on('zoomend', syncViewport);

    if (!initialFitDoneRef.current && plotsRef.current.length > 0) {
      initialFitDoneRef.current = true;
      if (!suppressInitialFit) {
        const activeOnly = plotsRef.current.filter((p) => p.visual.activeCount > 0);
        const targetGroup = activeOnly.length > 0 ? activeOnly : plotsRef.current;
        const bounds = buildLeafletBounds(targetGroup.map((p) => ({ lat: p.lat, lng: p.lng })));
        if (bounds) {
          map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
        }
      }
    }

    const actions: ActiveMapActions = {
      panToAndZoom: (lat: number, lng: number, minZoom = 16) => {
        const currentZoom = map.getZoom();
        const targetZoom = currentZoom < minZoom ? minZoom : currentZoom;
        map.setView([lat, lng], targetZoom, { animate: true });
      },
      fitBounds: (points: LatLngPoint[], paddingPx = 52) => {
        const bounds = buildLeafletBounds(points);
        if (bounds) {
          map.fitBounds(bounds, { padding: [paddingPx, paddingPx] });
        }
      },
    };
    onMapReady(actions);

    return () => {
      onMapReady(null);
      map.off('moveend', syncViewport);
      map.off('zoomend', syncViewport);

      userConeContainerRef.current = null;
      userMarkerRef.current = null;
      userAccuracyCircleRef.current = null;
      plotMarkersMapRef.current.clear();
      plotsLayerGroupRef.current = null;
      plotsCanvasRendererRef.current = null;
      labelsLayerGroupRef.current = null;
      routeLayerGroupRef.current = null;
      tileLayerRef.current = null;

      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sinkronkan ukuran peta Leaflet ketika mode layar penuh berubah atau ukuran container berubah
  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;

    const handleInvalidate = () => {
      map.invalidateSize({ animate: false });
    };

    const rafId = window.requestAnimationFrame(handleInvalidate);
    const timerId = window.setTimeout(handleInvalidate, 180);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        handleInvalidate();
      });
      resizeObserver.observe(container);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      resizeObserver?.disconnect();
    };
  }, [isMapFullscreen]);

  // Render 958 titik petak sebagai L.circleMarker pada L.canvas() bawaan Leaflet
  useEffect(() => {
    const plotsGroup = plotsLayerGroupRef.current;
    const renderer = plotsCanvasRendererRef.current;
    if (!plotsGroup || !renderer) return;

    plotsGroup.clearLayers();
    const markersMap = plotMarkersMapRef.current;
    markersMap.clear();

    const activeSelectedKey = selectedKeyRef.current;
    prevSelectedKeyRef.current = activeSelectedKey;

    // 3 tingkat urutan gambar: abu-abu di bawah -> selesai/aktif di tengah -> petak terpilih paling atas
    for (let pass = 0; pass < 3; pass++) {
      for (const plot of filteredPlots) {
        const isSelected = activeSelectedKey === plot.normalizedNoBlok;
        const isActiveOrDone =
          plot.visual.activeCount > 0 || plot.visual.category === 'selesai';
        const tier = isSelected ? 2 : isActiveOrDone ? 1 : 0;
        if (tier !== pass) continue;

        const opts = getPlotMarkerOptions(plot, isSelected);
        const marker = L.circleMarker([plot.lat, plot.lng], {
          renderer,
          radius: opts.radius,
          color: opts.color,
          weight: opts.weight,
          opacity: opts.opacity,
          fillColor: opts.fillColor,
          fillOpacity: opts.fillOpacity,
          interactive: true,
        });

        marker.on('click', () => {
          onSelectPlotRef.current(plot.normalizedNoBlok);
        });

        marker.addTo(plotsGroup);
        markersMap.set(plot.normalizedNoBlok, { marker, plot });
      }
    }
  }, [filteredPlots]);

  // Perbarui sorotan titik petak terpilih secara instan tanpa membangun ulang seluruh 958 marker
  useEffect(() => {
    const prevKey = prevSelectedKeyRef.current;
    if (prevKey === selectedBlokKey) return;

    const markersMap = plotMarkersMapRef.current;

    if (prevKey) {
      const prevEntry = markersMap.get(prevKey);
      if (prevEntry) {
        const prevOpts = getPlotMarkerOptions(prevEntry.plot, false);
        prevEntry.marker.setStyle(prevOpts);
        prevEntry.marker.setRadius(prevOpts.radius);
        if (
          prevEntry.plot.visual.activeCount === 0 &&
          prevEntry.plot.visual.category !== 'selesai'
        ) {
          prevEntry.marker.bringToBack();
        }
      }
    }

    if (selectedBlokKey) {
      const nextEntry = markersMap.get(selectedBlokKey);
      if (nextEntry) {
        const nextOpts = getPlotMarkerOptions(nextEntry.plot, true);
        nextEntry.marker.setStyle(nextOpts);
        nextEntry.marker.setRadius(nextOpts.radius);
        nextEntry.marker.bringToFront();
      }
    }

    prevSelectedKeyRef.current = selectedBlokKey;
  }, [selectedBlokKey]);

  const labeledPlots = useMemo(
    () =>
      filteredPlots.filter(
        (plot) => plot.visual.activeCount > 0 || plot.normalizedNoBlok === selectedBlokKey
      ),
    [filteredPlots, selectedBlokKey]
  );

  // Label tooltip & area ketuk untuk petak aktif dan petak terpilih
  useEffect(() => {
    const labelsGroup = labelsLayerGroupRef.current;
    if (!labelsGroup) return;

    labelsGroup.clearLayers();

    for (const plot of labeledPlots) {
      const isSelected = selectedBlokKey === plot.normalizedNoBlok;
      const labelText = `${plot.noBlok} · ${plot.luas.toFixed(2)} ha · ${plot.visual.shortLabel}`;
      const icon = L.divIcon({
        className: 'sitebu-leaflet-plot-icon',
        html: `<div class="relative h-0 w-0">
          <div aria-hidden="true" class="absolute -left-3.5 -top-3.5 h-7 w-7 rounded-full cursor-pointer"></div>
          <div class="sitebu-map-tooltip absolute bottom-3.5 left-1/2 -translate-x-1/2 cursor-pointer">${escapeHtml(
            labelText
          )}</div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([plot.lat, plot.lng], {
        icon,
        zIndexOffset: isSelected ? 400 : 250,
      });
      marker.on('click', () => {
        onSelectPlotRef.current(plot.normalizedNoBlok);
      });
      marker.addTo(labelsGroup);
    }
  }, [labeledPlots, selectedBlokKey]);

  // Lingkaran akurasi GPS, titik Posisi Anda, dan kerucut penunjuk arah 60fps
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!gpsEnabled || !userLocation) {
      userConeContainerRef.current = null;
      if (userAccuracyCircleRef.current) {
        userAccuracyCircleRef.current.remove();
        userAccuracyCircleRef.current = null;
      }
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
        userMarkerRef.current = null;
      }
      return;
    }

    const accuracyRadius = Math.min(Math.max(userLocation.accuracy, 10), 300);
    const latLng: L.LatLngExpression = [userLocation.lat, userLocation.lng];

    if (!userAccuracyCircleRef.current) {
      userAccuracyCircleRef.current = L.circle(latLng, {
        radius: accuracyRadius,
        color: '#0284C7',
        opacity: 0.85,
        weight: 1.5,
        fillColor: '#38BDF8',
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(map);
    } else {
      userAccuracyCircleRef.current.setLatLng(latLng);
      userAccuracyCircleRef.current.setRadius(accuracyRadius);
    }

    if (!userMarkerRef.current) {
      const startDeg = initialConeDegRef.current;
      const coneOpacity = startDeg !== null ? '1' : '0';
      const coneTransform = startDeg !== null ? `rotate(${startDeg.toFixed(1)}deg)` : 'rotate(0deg)';

      const wrapperEl = document.createElement('div');
      wrapperEl.className = 'sitebu-user-heading-marker relative h-0 w-0';
      wrapperEl.innerHTML = `
        <div class="sitebu-map-tooltip absolute bottom-4 left-1/2 -translate-x-1/2">
          Posisi Anda
        </div>
        <div class="relative h-[88px] w-[88px] -translate-x-1/2 -translate-y-1/2 pointer-events-none">
          <div
            data-heading-cone="true"
            style="position:absolute;inset:0;transform-origin:44px 44px;transform:${coneTransform};opacity:${coneOpacity};will-change:transform;transition:opacity 180ms ease-out;"
          >
            <svg width="88" height="88" viewBox="0 0 88 88" xmlns="http://www.w3.org/2000/svg" style="display:block;overflow:visible;">
              <defs>
                <radialGradient id="sitebu-heading-grad-leaflet" cx="44" cy="44" r="40" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stop-color="#0284C7" stop-opacity="0.58" />
                  <stop offset="55%" stop-color="#0EA5E9" stop-opacity="0.28" />
                  <stop offset="100%" stop-color="#38BDF8" stop-opacity="0" />
                </radialGradient>
              </defs>
              <path d="M 44 44 L 22 9 A 40 40 0 0 1 66 9 Z" fill="url(#sitebu-heading-grad-leaflet)" />
              <path d="M 44 25 L 39 33 L 49 33 Z" fill="#0284C7" stroke="#FFFFFF" stroke-width="1.3" stroke-linejoin="round" />
            </svg>
          </div>
          <svg width="88" height="88" viewBox="0 0 88 88" xmlns="http://www.w3.org/2000/svg" style="position:relative;display:block;">
            <circle cx="44" cy="44" r="10" fill="#ffffff" />
            <circle cx="44" cy="44" r="7.2" fill="#0284C7" />
          </svg>
        </div>
      `;
      userConeContainerRef.current = wrapperEl;

      const icon = L.divIcon({
        className: 'sitebu-leaflet-user-icon',
        html: wrapperEl,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      userMarkerRef.current = L.marker(latLng, {
        icon,
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(map);
    } else {
      const el = userMarkerRef.current.getElement();
      if (el?.firstElementChild instanceof HTMLDivElement) {
        userConeContainerRef.current = el.firstElementChild;
      }
      userMarkerRef.current.setLatLng(latLng);
    }
  }, [gpsEnabled, userLocation, userConeContainerRef]);

  // Gambar garis jalur jalan OSRM, garis titik-titik akses masuk petak, serta pin ujung jalan & target petak
  useEffect(() => {
    const routeGroup = routeLayerGroupRef.current;
    if (!routeGroup) return;

    routeGroup.clearLayers();
    if (!activeRoute) return;

    const drawDottedSegment = (pts: [LatLngPoint, LatLngPoint]) => {
      const latLngs: L.LatLngExpression[] = pts.map((p) => [p.lat, p.lng]);
      L.polyline(latLngs, {
        color: '#FFFFFF',
        weight: 7,
        opacity: 0.95,
        dashArray: '1, 11',
        lineCap: 'round',
        interactive: false,
      }).addTo(routeGroup);

      L.polyline(latLngs, {
        color: '#2563EB',
        weight: 4.5,
        opacity: 1,
        dashArray: '1, 11',
        lineCap: 'round',
        interactive: false,
      }).addTo(routeGroup);
    };

    if (activeRoute.startConnector) {
      drawDottedSegment(activeRoute.startConnector);
    }

    if (activeRoute.coords.length >= 2) {
      const roadLatLngs: L.LatLngExpression[] = activeRoute.coords.map((p) => [p.lat, p.lng]);
      L.polyline(roadLatLngs, {
        color: '#FFFFFF',
        weight: 9,
        opacity: 0.94,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(routeGroup);

      L.polyline(roadLatLngs, {
        color: '#2563EB',
        weight: 5.5,
        opacity: 1,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(routeGroup);
    }

    if (activeRoute.endConnector) {
      drawDottedSegment(activeRoute.endConnector);
    }

    const roadEndPoint =
      activeRoute.endConnector && activeRoute.coords.length > 0
        ? activeRoute.coords[activeRoute.coords.length - 1]
        : null;

    if (roadEndPoint) {
      L.circleMarker([roadEndPoint.lat, roadEndPoint.lng], {
        radius: 5.5,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#2563EB',
        fillOpacity: 1,
        interactive: false,
      }).addTo(routeGroup);
    }

    L.circleMarker([activeRoute.targetLat, activeRoute.targetLng], {
      radius: 7.5,
      color: '#FFFFFF',
      weight: 2.5,
      fillColor: '#DC2626',
      fillOpacity: 1,
      interactive: false,
    }).addTo(routeGroup);
  }, [activeRoute]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full bg-slate-200"
      aria-label="Peta Satelit ESRI World Imagery (Leaflet)"
    />
  );
};
