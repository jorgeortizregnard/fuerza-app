// Gráficas sencillas en SVG (sin librerías): líneas para la evolución y barras para el volumen.
// Usan los colores de la marca a través de variables CSS, así funcionan en modo claro y oscuro.
import { useId } from 'react';

export type Point = { t: number; y: number };

const W = 320;
const fmtN = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1 });
const fmtD = (t: number) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

function niceRange(min: number, max: number, unit: 'kg' | 'reps'): [number, number] {
  if (min === max) return [Math.max(0, min - (unit === 'reps' ? 2 : 5)), max + (unit === 'reps' ? 2 : 5)];
  const pad = (max - min) * 0.15;
  const step = unit === 'reps' ? 1 : 2.5;
  return [Math.max(0, Math.floor((min - pad) / step) * step), Math.ceil((max + pad) / step) * step];
}

export function LineChart({ points, unit, height = 150, label }: { points: Point[]; unit: 'kg' | 'reps'; height?: number; label: string }) {
  const gid = useId().replace(/:/g, '');
  if (!points.length) return null;
  const pts = [...points].sort((a, b) => a.t - b.t);
  const H = height;
  const L = 36, R = 14, T = 18, B = 22;
  const [y0, y1] = niceRange(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)), unit);
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t: number) => (t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const area = `${d} L${x(t1).toFixed(1)},${H - B} L${x(t0).toFixed(1)},${H - B} Z`;
  const last = pts[pts.length - 1];
  const u = unit === 'kg' ? ' kg' : '';
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: de ${fmtN(pts[0].y)}${u} a ${fmtN(last.y)}${u}`}>
      <defs>
        <linearGradient id={`a${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity=".28" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[...new Set([y0, Math.round((y0 + y1) / 2 / (unit === 'reps' ? 1 : 2.5)) * (unit === 'reps' ? 1 : 2.5), y1])].map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end" className="axis">{fmtN(v)}</text>
        </g>
      ))}
      {pts.length > 1 && <path d={area} fill={`url(#a${gid})`} />}
      {pts.length > 1 && <path d={d} className="line" />}
      {pts.map((p) => <circle key={p.t} cx={x(p.t)} cy={y(p.y)} r={p === last ? 5 : 3} className={p === last ? 'dot last' : 'dot'} />)}
      <text x={Math.min(x(last.t), W - R)} y={y(last.y) - 10} textAnchor={pts.length > 1 ? 'end' : 'middle'} className="val">{fmtN(last.y)}{u}</text>
      <text x={L} y={H - 4} className="axis">{fmtD(t0)}</text>
      {t1 !== t0 && <text x={W - R} y={H - 4} textAnchor="end" className="axis">{fmtD(t1)}</text>}
    </svg>
  );
}

export function BarChart({ bars, height = 150, label, target }: { bars: { key: string; label: string; v: number; current?: boolean }[]; height?: number; label: string; target?: number }) {
  const H = height;
  const L = 6, R = 6, T = 18, B = 22;
  const max = Math.max(1, target ?? 0, ...bars.map((b) => b.v));
  const slot = (W - L - R) / bars.length;
  const bw = Math.min(26, slot * 0.62);
  const k = (v: number) => (v >= 10000 ? `${fmtN(Math.round(v / 100) / 10)}k` : fmtN(Math.round(v)));
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <line x1={L} x2={W - R} y1={H - B} y2={H - B} className="grid" />
      {target != null && <line x1={L} x2={W - R} y1={H - B - (target / max) * (H - T - B)} y2={H - B - (target / max) * (H - T - B)} className="target" />}
      {bars.map((b, i) => {
        const h = (b.v / max) * (H - T - B);
        const cx = L + slot * i + slot / 2;
        return (
          <g key={b.key}>
            <rect x={cx - bw / 2} y={H - B - h} width={bw} height={Math.max(h, b.v ? 2 : 0)} rx={4} className={b.current ? "vbar cur" : "vbar"} />
            {b.v > 0 && <text x={cx} y={H - B - h - 5} textAnchor="middle" className="val small">{k(b.v)}</text>}
            <text x={cx} y={H - 6} textAnchor="middle" className="axis">{b.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
