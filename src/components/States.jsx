import { CloudOff, RotateCcw, SearchX } from 'lucide-react';
import { motion } from 'framer-motion';

export function PosterSkeleton({ count = 6 }) {
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i}>
          <div className="skeleton aspect-[2/3] rounded-2xl" />
          <div className="skeleton mt-2 h-3.5 w-4/5 rounded" />
          <div className="skeleton mt-1.5 h-3 w-3/5 rounded" />
        </div>
      ))}
    </div>
  );
}

export function RowSkeleton() {
  return (
    <div className="flex gap-3 overflow-hidden">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="w-[132px] shrink-0 sm:w-[156px]">
          <div className="skeleton aspect-[2/3] rounded-2xl" />
          <div className="skeleton mt-2 h-3.5 w-4/5 rounded" />
          <div className="skeleton mt-1.5 h-3 w-3/5 rounded" />
        </div>
      ))}
    </div>
  );
}

export function HeroSkeleton() {
  return <div className="skeleton h-[58vh] min-h-[380px] w-full rounded-3xl lg:h-[64vh]" />;
}

export function EmptyState({ title = 'Belum nemu yang cocok?', message = 'Yah, kontennya belum tersedia.', action }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-14 text-center"
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet2/15 text-electric">
        <SearchX className="h-7 w-7" />
      </span>
      <h3 className="text-lg font-bold">{title}</h3>
      <p className="max-w-sm text-sm text-zinc-400">{message}</p>
      {action}
    </motion.div>
  );
}

export function ErrorState({ onRetry, message = 'Koneksinya lagi ngadat. Coba lagi, siapa tahu udah muncul.' }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center gap-3 rounded-3xl border border-white/10 bg-white/[0.02] px-6 py-14 text-center"
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-300">
        <CloudOff className="h-7 w-7" />
      </span>
      <h3 className="text-lg font-bold">Yah, gagal dimuat</h3>
      <p className="max-w-sm text-sm text-zinc-400">{message}</p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-1 inline-flex items-center gap-2 rounded-full bg-violet2 px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition hover:bg-violet-500 active:scale-95"
        >
          <RotateCcw className="h-4 w-4" /> Coba lagi
        </button>
      )}
    </motion.div>
  );
}
