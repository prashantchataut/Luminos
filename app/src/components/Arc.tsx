/** Semi-circle gauge drawn with round caps. `v` is 0..1. */
export default function Arc({ v, size = 150, label, sub }: { v: number; size?: number; label: string; sub: string }) {
  const r = size / 2 - 12, cx = size / 2, cy = size / 2 + 4, L = Math.PI * r;
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  return (
    <div className="relative" style={{ width: size, height: size / 2 + 22 }} role="img" aria-label={`${label} ${sub}`}>
      <svg width={size} height={size / 2 + 22} viewBox={`0 0 ${size} ${size / 2 + 22}`}>
        <defs><linearGradient id={`arcg${size}`} x1="0" x2="1"><stop offset="0" stopColor="var(--accent)" /><stop offset="1" stopColor="var(--cyan)" /></linearGradient></defs>
        <path d={d} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="11" strokeLinecap="round" />
        <path d={d} fill="none" stroke={`url(#arcg${size})`} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${L * Math.max(0.04, Math.min(1, v))} ${L}`} style={{ transition: "stroke-dasharray 700ms var(--spring)", filter: "drop-shadow(0 0 8px var(--accent-soft))" }} />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center"><div className="text-[26px] font-bold leading-none num">{label}</div><div className="text-[11.5px] mt-1 mute">{sub}</div></div>
    </div>
  );
}

