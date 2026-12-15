// Small stroke icons, drawn inline so they follow the text color.
const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const Icon = {
  back: (s = 20) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>,
  search: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>,
  check: (s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} strokeWidth={3} aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>,
  bell: (s = 36) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>,
  qr: (s = 22) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3M21 14v7h-7" /></svg>,
  download: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>,
  image: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2" /><path d="M21 16l-5-5-9 8" /></svg>,
  sound: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></svg>,
  mute: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6" /></svg>,
  clock: (s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  dish: (s = 28) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} strokeWidth={1.6} aria-hidden="true"><path d="M3 14h18a9 9 0 0 1-18 0zM12 5v3M8 6v2M16 6v2" /></svg>,
};
