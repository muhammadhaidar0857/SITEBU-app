import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  onRefresh: () => Promise<void>;
  disabled?: boolean;
  children: React.ReactNode;
}

const PULL_ACTIVATE_PX = 16;
const PULL_THRESHOLD_PX = 72;
const PULL_MAX_PX = 110;

export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  onRefresh,
  disabled = false,
  children,
}) => {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const trackingRef = useRef(false);
  const lockedHorizontalRef = useRef(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const pullDistanceRef = useRef(0);
  const isRefreshingRef = useRef(false);

  useEffect(() => {
    isRefreshingRef.current = isRefreshing;
  }, [isRefreshing]);

  const executeRefresh = useCallback(async () => {
    if (isRefreshingRef.current) return;
    isRefreshingRef.current = true;
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      isRefreshingRef.current = false;
      setIsRefreshing(false);
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  }, [onRefresh]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (disabled || isRefreshingRef.current) return;
    if (e.touches.length !== 1) return;

    // Abaikan gesture jika sedang ada modal/dialog terbuka atau scroll bukan di paling atas
    if (typeof window !== 'undefined' && window.scrollY > 2) return;
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) {
      return;
    }

    const target = e.target as HTMLElement | null;
    if (
      target &&
      target.closest('input, textarea, select, [data-no-pull-refresh="true"]')
    ) {
      return;
    }

    trackingRef.current = true;
    lockedHorizontalRef.current = false;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!trackingRef.current || disabled || isRefreshingRef.current) return;
    if (e.touches.length !== 1) {
      trackingRef.current = false;
      pullDistanceRef.current = 0;
      setPullDistance(0);
      return;
    }

    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;

    // Jika scroll halaman turun dari posisi > 0 atau geser ke samping (tabel/grafik), batalkan pull-to-refresh
    if (typeof window !== 'undefined' && window.scrollY > 2 && pullDistanceRef.current === 0) {
      trackingRef.current = false;
      return;
    }

    if (!lockedHorizontalRef.current && pullDistanceRef.current === 0) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > dy) {
        lockedHorizontalRef.current = true;
        trackingRef.current = false;
        return;
      }
    }

    if (dy <= 0) {
      if (pullDistanceRef.current !== 0) {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
      return;
    }

    if (dy < PULL_ACTIVATE_PX) {
      return;
    }

    const damped = Math.min(PULL_MAX_PX, Math.round((dy - PULL_ACTIVATE_PX) * 0.55));
    pullDistanceRef.current = damped;
    setPullDistance(damped);
  };

  const handleTouchEnd = () => {
    if (!trackingRef.current) return;
    trackingRef.current = false;

    const finalPull = pullDistanceRef.current;
    if (finalPull >= PULL_THRESHOLD_PX && !disabled && !isRefreshingRef.current) {
      void executeRefresh();
    } else {
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  };

  const handleTouchCancel = () => {
    trackingRef.current = false;
    if (!isRefreshingRef.current) {
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  };

  const readyToTrigger = pullDistance >= PULL_THRESHOLD_PX;
  const showIndicator = isRefreshing || pullDistance > 0;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      className="relative"
    >
      {/* Indikator Pull-to-Refresh kontras tinggi */}
      <div
        aria-live="polite"
        className={`print:hidden overflow-hidden transition-all duration-150 ${
          showIndicator ? 'mb-3 max-h-20 opacity-100' : 'mb-0 max-h-0 opacity-0'
        }`}
      >
        <div
          className={`flex items-center justify-center gap-2.5 rounded-xl border-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold transition-colors ${
            isRefreshing
              ? 'border-emerald-900 bg-emerald-800 text-white'
              : readyToTrigger
                ? 'border-emerald-800 bg-emerald-100 text-emerald-950'
                : 'border-slate-900 bg-white text-slate-900'
          }`}
        >
          {isRefreshing ? (
            <>
              <RefreshCw className="h-4 w-4 shrink-0 animate-spin" />
              <span>Memuat ulang data dari server...</span>
            </>
          ) : readyToTrigger ? (
            <>
              <RefreshCw className="h-4 w-4 shrink-0 rotate-180 transition-transform" />
              <span>Lepaskan untuk muat ulang data</span>
            </>
          ) : (
            <>
              <ArrowDown className="h-4 w-4 shrink-0" />
              <span>Tarik ke bawah untuk muat ulang</span>
            </>
          )}
        </div>
      </div>

      {children}
    </div>
  );
};
