const SYMBOLS = [
  "$", "€", "£", "¥", "₹", "₽", "₩", "₺", "₪", "₫",
  "₦", "₱", "₡", "¢", "฿", "₴", "₸", "₿",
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
  return Array.from({ length: 48 }, (_, i) => ({
    sym: SYMBOLS[i % SYMBOLS.length],
    left: rand() * 100,
    top: rand() * 100,
    size: 18 + rand() * 54,
    rot: -28 + rand() * 56,
    opacity: 0.04 + rand() * 0.06,
  }));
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
          className="absolute font-semibold text-ink-faint"
          style={{
            left: `${s.left}%`,
            top: `${s.top}%`,
            fontSize: `${s.size}px`,
            transform: `rotate(${s.rot}deg)`,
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