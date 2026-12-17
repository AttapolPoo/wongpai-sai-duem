// Small stroke icons, drawn inline so they follow the text color.
const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const Icon = {
  back: (s = 20) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>,
  search: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>,
  check: (s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} strokeWidth={3} aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>,
  bell: (s = 36) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>,
  qr: (s = 22) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3M21 14v7h-7" /></svg>,
  cash: (s = 22) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 10v4M18 10v4" /></svg>,
  bank: (s = 20) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" /></svg>,
  download: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>,
  image: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="11" r="2" /><path d="M21 16l-5-5-9 8" /></svg>,
  sound: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></svg>,
  mute: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6" /></svg>,
  clock: (s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  bag: (s = 28) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} strokeWidth={1.8} aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  scooter: (s = 36) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><circle cx="6" cy="17" r="2.5" /><circle cx="18" cy="17" r="2.5" /><path d="M8.5 17h7M14 6h3l1.5 8.5M6 14.5V10h6l2 4.5" /></svg>,
  phone: (s = 16) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>,
  chat: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5z" /></svg>,
  send: (s = 18) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} aria-hidden="true"><path d="M4 12l16-8-6 16-3-7-7-1z" /></svg>,
  dish: (s = 28) => <svg width={s} height={s} viewBox="0 0 24 24" {...base} strokeWidth={1.6} aria-hidden="true"><path d="M3 14h18a9 9 0 0 1-18 0zM12 5v3M8 6v2M16 6v2" /></svg>,
};
