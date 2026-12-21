const SYMBOLS = [
  "$", "€", "£", "¥", "₹", "₽", "₩", "₺", "₪", "₫",
  "₦", "₱", "₡", "¢", "฿", "₴", "₸", "₿",
  "₨", "₮", "₲", "₾", "₼", "₤", "₣", "₵",
  "₠", "₥", "₧", "₯", "₳", "₶", "৳", "₭",
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCATTER = (() => {
  const rand = mulberry32(20261221);
  const placed: { cx: number; cy: number; w: number; h: number }[] = [];
  const items: {
    sym: string;
    left: number;
    top: number;
    size: number;
    rot: number;
    opacity: number;
  }[] = [];
  for (let i = 0; i < 144; i++) {
    const size = 18 + rand() * 54;
    const w = ((size * 0.72) / 1600) * 100;
    const h = ((size * 1.15) / 900) * 100;
    let spot: { cx: number; cy: number } | null = null;
    for (let attempt = 0; attempt < 150 && spot === null; attempt++) {
      const cx = rand() * 100;
      const cy = rand() * 100;
      const collides = placed.some(
        (p) =>
          Math.abs(cx - p.cx) * 2 < w + p.w && Math.abs(cy - p.cy) * 2 < h + p.h,
      );
      if (!collides) spot = { cx, cy };
    }
    if (spot === null) continue;
    placed.push({ cx: spot.cx, cy: spot.cy, w, h });
    items.push({
      sym: SYMBOLS[i % SYMBOLS.length],
      left: spot.cx,
      top: spot.cy,
      size,
      rot: -28 + rand() * 56,
      opacity: 0.08 + rand() * 0.08,
    });
  }
  return items;
})();

export function CurrencyScatter() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 select-none overflow-hidden"
    >
      {SCATTER.map((s, i) => (
        <span
          key={i}
          className="absolute font-semibold text-accent"
          style={{
            left: `${s.left}%`,
            top: `${s.top}%`,
            fontSize: `${s.size}px`,
            transform: `translate(-50%, -50%) rotate(${s.rot}deg)`,
            opacity: s.opacity,
          }}
        >
          {s.sym}
        </span>
      ))}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_50%,var(--color-canvas),transparent)]" />
    </div>
  );
}