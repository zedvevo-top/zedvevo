import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getActiveBanners } from '@/lib/api';
import type { HeroBanner } from '@/types/index';
import heroStageImg from '@/assets/images/hero_zedvevo_stage_1797167434927.jpg';
import heroStudioImg from '@/assets/images/hero_zedvevo_studio_1797167435758.jpg';
import heroAwardsImg from '@/assets/images/hero_zedvevo_awards_1797167435757.jpg';

const SLIDE_INTERVAL = 6000;

const DEFAULT_HERO_BANNERS: HeroBanner[] = [
  {
    id: 'default-stage',
    title: "Stream Zambia's Finest Music",
    subtitle: 'Discover trending tracks, official music videos, and exclusive releases on zedvevo.xyz',
    image_url: heroStageImg,
    button_text: 'Explore Music',
    button_url: '/music',
    is_active: true,
    display_order: 1,
  },
  {
    id: 'default-studio',
    title: 'Built for Zambian Creators',
    subtitle: 'Upload your music and videos, grow your fanbase, and track your earnings',
    image_url: heroStudioImg,
    button_text: 'Upload Track',
    button_url: '/upload',
    is_active: true,
    display_order: 2,
  },
  {
    id: 'default-awards',
    title: 'ZedVevo Music Awards 2026',
    subtitle: 'Celebrate top Zambian artists and vote for your favorite nominees',
    image_url: heroAwardsImg,
    button_text: 'Vote Now',
    button_url: '/awards',
    is_active: true,
    display_order: 3,
  },
];

export default function HeroSlider() {
  const [banners, setBanners] = useState<HeroBanner[]>(DEFAULT_HERO_BANNERS);
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const [kenDir, setKenDir] = useState(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartX = useRef(0);

  useEffect(() => {
    getActiveBanners()
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          setBanners(rows);
          setCurrent(0);
        } else {
          setBanners(DEFAULT_HERO_BANNERS);
        }
      })
      .catch(() => {
        setBanners(DEFAULT_HERO_BANNERS);
      });
  }, []);

  const go = useCallback((idx: number) => {
    setCurrent(idx);
    setKenDir(prev => !prev);
  }, []);

  const next = useCallback(() => {
    setBanners(prev => {
      if (prev.length > 0) go((current + 1) % prev.length);
      return prev;
    });
  }, [current, go]);

  const prev = useCallback(() => {
    setBanners(prev => {
      if (prev.length > 0) go((current - 1 + prev.length) % prev.length);
      return prev;
    });
  }, [current, go]);

  useEffect(() => {
    if (paused || banners.length < 2) return;
    timerRef.current = setTimeout(() => {
      setCurrent(c => (c + 1) % banners.length);
      setKenDir(d => !d);
    }, SLIDE_INTERVAL);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [current, paused, banners.length]);

  const handleInteraction = () => {
    setPaused(true);
    setTimeout(() => setPaused(false), 8000);
  };

  const onTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX; };
  const onTouchEnd = (e: React.TouchEvent) => {
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 40) { handleInteraction(); diff > 0 ? next() : prev(); }
  };

  if (!banners.length) return null;

  const banner = banners[current] || banners[0];

  return (
    <section
      className="relative w-full h-[310px] sm:h-[380px] md:h-[460px] lg:h-[520px] overflow-hidden select-none bg-zinc-950"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Slides */}
      {banners.map((b, i) => (
        <div
          key={b.id || i}
          className={`absolute inset-0 transition-opacity duration-1000 ${i === current ? 'opacity-100 z-10' : 'opacity-0 z-0'}`}
        >
          <img
            src={b.image_url || heroStageImg}
            alt={b.title || 'ZedVevo Featured Banner'}
            referrerPolicy="no-referrer"
            onError={(e) => {
              const target = e.currentTarget;
              const fallback = DEFAULT_HERO_BANNERS[i % DEFAULT_HERO_BANNERS.length].image_url;
              if (target.src !== fallback) target.src = fallback;
            }}
            className={`w-full h-full object-cover object-center ${i === current ? (kenDir ? 'animate-ken-burns' : 'animate-ken-burns-reverse') : ''}`}
          />
          {/* Gradient overlay */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/35" />
        </div>
      ))}

      {/* Content overlay */}
      <div className="absolute inset-0 z-20 flex items-end pt-16">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 pb-9 sm:pb-12 md:pb-16">
          <div key={current} className="animate-slide-fade-in max-w-xl">
            <p className="text-accent text-[11px] sm:text-xs md:text-sm font-semibold uppercase tracking-widest mb-1.5 sm:mb-2">
              zedvevo.xyz
            </p>
            <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold text-white leading-tight mb-2 sm:mb-3 text-balance">
              {banner.title}
            </h1>
            {banner.subtitle && (
              <p className="text-white/85 text-xs sm:text-sm md:text-base mb-4 sm:mb-5 text-pretty line-clamp-2 sm:line-clamp-none">
                {banner.subtitle}
              </p>
            )}
            {banner.button_text && banner.button_url && (
              <Button asChild size="sm" className="bg-accent hover:bg-accent/90 text-accent-foreground border-0 h-8 sm:h-9 px-4 text-xs sm:text-sm">
                <Link to={banner.button_url}>{banner.button_text}</Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Prev/Next (hidden on tiny mobile, swipeable on touch) */}
      {banners.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => { handleInteraction(); prev(); }}
            className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full glass-dark items-center justify-center text-white/80 hover:text-white transition-colors"
            aria-label="Previous slide"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => { handleInteraction(); next(); }}
            className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full glass-dark items-center justify-center text-white/80 hover:text-white transition-colors"
            aria-label="Next slide"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Indicators */}
      {banners.length > 1 && (
        <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5">
          {banners.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => { handleInteraction(); go(i); }}
              className={`rounded-full transition-all duration-300 ${
                i === current ? 'w-6 h-1.5 sm:h-2 bg-accent' : 'w-1.5 sm:w-2 h-1.5 sm:h-2 bg-white/50 hover:bg-white/80'
              }`}
              aria-label={`Go to slide ${i + 1}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
