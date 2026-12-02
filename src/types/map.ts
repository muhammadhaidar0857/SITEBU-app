import { Divisi3MapPlot } from '../data/divisi3MapPlots';
import { PlotDurationVisual } from '../utils/utmConverter';

export interface EnrichedMapPlot extends Divisi3MapPlot {
  visual: PlotDurationVisual;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface MapCameraState {
  center: LatLngPoint;
  zoom: number;
}

export interface ActiveMapActions {
  panToAndZoom: (lat: number, lng: number, minZoom?: number) => void;
  fitBounds: (points: LatLngPoint[], paddingPx?: number) => void;
}

export interface ActiveRouteState {
  targetBlokKey: string;
  targetNoBlok: string;
  targetLat: number;
  targetLng: number;
  startConnector: [LatLngPoint, LatLngPoint] | null;
  coords: LatLngPoint[];
  endConnector: [LatLngPoint, LatLngPoint] | null;
  distanceMeters: number;
  durationSeconds: number | null;
}
