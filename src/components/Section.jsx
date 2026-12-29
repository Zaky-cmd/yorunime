import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function SectionHeader({ title, subtitle, to, icon: Icon }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-tight sm:text-xl">
          {Icon && <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet2/15 text-electric"><Icon className="h-5 w-5" /></span>}
          {title}
        </h2>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {to && (
        <Link to={to} className="group flex shrink-0 items-center gap-1 text-sm font-semibold text-electric hover:text-violet-300">
          Lihat semua
          <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
    </div>
  );
}

export function Carousel({ children, label }) {
  const ref = useRef(null);
  const scroll = (dir) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  return (
    <div className="group/carousel relative">
      <div ref={ref} aria-label={label}
        className="carousel-scroll no-scrollbar -mx-4 flex snap-x snap-proximity gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1 sm:mx-0 sm:px-0 lg:gap-4">
        {children}
      </div>
      <button type="button" aria-label="Geser ke kiri" onClick={() => scroll(-1)}
        className="glass absolute -left-3 top-[38%] z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white opacity-0 shadow-card transition hover:bg-violet2 group-hover/carousel:opacity-100 lg:flex">
        <ChevronLeft className="h-5 w-5" />
      </button>
      <button type="button" aria-label="Geser ke kanan" onClick={() => scroll(1)}
        className="glass absolute -right-3 top-[38%] z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white opacity-0 shadow-card transition hover:bg-violet2 group-hover/carousel:opacity-100 lg:flex">
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  );
}

export function Reveal({ children, className }) {
  return <section className={`cv-section anim-fade-in ${className || ''}`}>{children}</section>;
}

/**
 * Section di bawah fold: anaknya baru dirender saat mendekati viewport,
 * supaya DOM awal home kecil dan scroll ringan di HP.
 */
export function LazySection({ children, className, eager = false }) {
  const ref = useRef(null);
  const [show, setShow] = useState(eager);
  useEffect(() => {
    if (show) return undefined;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setShow(true); return undefined; }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) { setShow(true); observer.disconnect(); }
      },
      { rootMargin: '900px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [show]);
  return (
    <section ref={ref} className={className}>
      {show ? children : <div aria-hidden="true" className="min-h-[320px]" />}
    </section>
  );
}
