import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Cegah zoom layar di seluruh aplikasi PWA selain kanvas peta interaktif (.leaflet-container)
if (typeof document !== 'undefined') {
  const isInsideInteractiveMap = (target: EventTarget | null): boolean =>
    target instanceof Element && Boolean(target.closest('.leaflet-container'));

  const preventGestureZoom = (event: Event) => {
    if (!isInsideInteractiveMap(event.target)) {
      event.preventDefault();
    }
  };

  document.addEventListener('gesturestart', preventGestureZoom, { passive: false });
  document.addEventListener('gesturechange', preventGestureZoom, { passive: false });
  document.addEventListener('gestureend', preventGestureZoom, { passive: false });

  document.addEventListener(
    'touchstart',
    (event: TouchEvent) => {
      if (event.touches.length > 1 && !isInsideInteractiveMap(event.target)) {
        event.preventDefault();
      }
    },
    { passive: false }
  );

  document.addEventListener(
    'touchmove',
    (event: TouchEvent) => {
      if (event.touches.length > 1 && !isInsideInteractiveMap(event.target)) {
        event.preventDefault();
      }
    },
    { passive: false }
  );

  document.addEventListener(
    'wheel',
    (event: WheelEvent) => {
      if ((event.ctrlKey || event.metaKey) && !isInsideInteractiveMap(event.target)) {
        event.preventDefault();
      }
    },
    { passive: false }
  );
}

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
