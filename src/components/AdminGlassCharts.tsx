import React, { useMemo, useState } from 'react';
import { Track } from '../types';

interface ChartBaseProps {
  tracks: Track[];
  isLight: boolean;
}

/**
 * Smooth SVG area + line chart visualizing real cumulative track additions by month.
 * Uses only real timestamps from the loaded track catalog (no mock values).
 */
export const LibraryTrendChart: React.FC<ChartBaseProps> = ({ tracks, isLight }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const series = useMemo(() => {
    const monthBuckets = new Map<string, { label: string; count: number; sortKey: number }>();

    for (const t of tracks) {
      const ts = typeof t.dateAdded === 'number' && t.dateAdded > 0 ? t.dateAdded : Date.now();
      const d = new Date(ts);
      const y = d.getFullYear();
      const m = d.getMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      const sortKey = y * 12 + m;
      const label = d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
      const prev = monthBuckets.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        monthBuckets.set(key, { label, count: 1, sortKey });
      }
    }

    const sorted = Array.from(monthBuckets.values()).sort((a, b) => a.sortKey - b.sortKey);
    // Keep last 8 active buckets for clean spacing, computing cumulative totals
    const totalBefore = sorted
      .slice(0, Math.max(0, sorted.length - 8))
      .reduce((sum, item) => sum + item.count, 0);
    const tail = sorted.slice(-8);

    let running = totalBefore;
    const points = tail.map((item) => {
      running += item.count;
      return {
        label: item.label,
        added: item.count,
        total: running,
      };
    });

    if (points.length === 1) {
      return [
        { label: 'Start', added: 0, total: Math.max(0, points[0].total - points[0].added) },
        points[0],
      ];
    }
    return points;
  }, [tracks]);

  const width = 560;
  const height = 190;
  const padX = 28;
  const padTop = 20;
  const padBottom = 30;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const maxVal = Math.max(10, ...series.map((p) => p.total));
  const minVal = Math.min(...series.map((p) => p.total));
  const range = Math.max(1, maxVal - Math.max(0, Math.floor(minVal * 0.85)));
  const baseline = Math.max(0, Math.floor(minVal * 0.85));

  const coords = series.map((p, idx) => {
    const x =
      series.length > 1
        ? padX + (idx / (series.length - 1)) * chartW
        : width / 2;
    const y = padTop + chartH - ((p.total - baseline) / range) * chartH;
    return { ...p, x, y };
  });

  // Smooth cubic bezier path
  const linePath = coords.reduce((acc, pt, i) => {
    if (i === 0) return `M ${pt.x} ${pt.y}`;
    const prev = coords[i - 1];
    const cx = (prev.x + pt.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
  }, '');

  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x} ${padTop + chartH} L ${coords[0].x} ${padTop + chartH} Z`
      : '';

  const activePoint = hoveredIdx !== null ? coords[hoveredIdx] : coords[coords.length - 1];
  const strokeColor = isLight ? '#2563EB' : '#60A5FA';
  const gridColor = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)';
  const labelColor = isLight ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.5)';

  return (
    <div
      className={`rounded-3xl p-5 sm:p-6 backdrop-blur-xl transition-colors ${
        isLight
          ? 'bg-white/55 border border-white/70 shadow-[0_12px_32px_rgba(31,38,135,0.06)]'
          : 'bg-white/[0.06] border border-white/[0.12] shadow-[0_16px_40px_rgba(0,0,0,0.35)]'
      }`}
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h3 className={`text-sm font-semibold tracking-tight ${isLight ? 'text-neutral-900' : 'text-white'}`}>
            Library Growth
          </h3>
          <p className={`text-xs mt-0.5 ${isLight ? 'text-neutral-600' : 'text-white/55'}`}>
            Cumulative catalog entries by upload month
          </p>
        </div>
        {activePoint && (
          <div className="text-right shrink-0">
            <div className={`text-xl font-bold tabular-nums leading-none ${isLight ? 'text-neutral-900' : 'text-white'}`}>
              {activePoint.total}
            </div>
            <div className={`text-[11px] tabular-nums mt-1 ${isLight ? 'text-blue-700' : 'text-blue-300'}`}>
              +{activePoint.added} in {activePoint.label}
            </div>
          </div>
        )}
      </div>

      {tracks.length === 0 ? (
        <div className={`h-[190px] flex items-center justify-center text-xs ${isLight ? 'text-neutral-500' : 'text-white/45'}`}>
          No catalog tracks loaded yet.
        </div>
      ) : (
        <div className="w-full overflow-hidden">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto block" role="img" aria-label="Library growth chart">
            <defs>
              <linearGradient id={isLight ? 'novaAreaLight' : 'novaAreaDark'} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity={isLight ? '0.26' : '0.32'} />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Subtle horizontal guide lines */}
            {[0, 0.5, 1].map((t) => {
              const y = padTop + chartH * t;
              return (
                <line
                  key={t}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke={gridColor}
                  strokeDasharray="4 4"
                />
              );
            })}

            {/* Area & line */}
            <path d={areaPath} fill={`url(#${isLight ? 'novaAreaLight' : 'novaAreaDark'})`} />
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Interactive dots & x-axis labels */}
            {coords.map((pt, i) => {
              const isActive = hoveredIdx === i || (hoveredIdx === null && i === coords.length - 1);
              return (
                <g
                  key={pt.label + i}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(i)}
                  className="cursor-pointer"
                >
                  <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                  {isActive && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="7"
                      fill={strokeColor}
                      fillOpacity="0.2"
                    />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isActive ? '4.5' : '3'}
                    fill={isActive ? strokeColor : isLight ? '#FFFFFF' : '#0F172A'}
                    stroke={strokeColor}
                    strokeWidth="2"
                  />
                  <text
                    x={pt.x}
                    y={height - 8}
                    textAnchor="middle"
                    fontSize="11"
                    fill={isActive ? (isLight ? '#0F172A' : '#FFFFFF') : labelColor}
                    fontWeight={isActive ? '600' : '400'}
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

/**
 * Clean SVG Donut / Ring chart displaying real audio format distribution.
 */
export const FormatDonutChart: React.FC<ChartBaseProps> = ({ tracks, isLight }) => {
  const segments = useMemo(() => {
    const counts = { M4A: 0, MP3: 0, FLAC: 0, WAV: 0, Other: 0 };
    for (const t of tracks) {
      const f = String(t.format || '').toUpperCase();
      if (f === 'M4A') counts.M4A += 1;
      else if (f === 'MP3') counts.MP3 += 1;
      else if (f === 'FLAC') counts.FLAC += 1;
      else if (f === 'WAV') counts.WAV += 1;
      else counts.Other += 1;
    }

    const palette: Record<string, string> = isLight
      ? { M4A: '#2563EB', MP3: '#D97706', FLAC: '#0D9488', WAV: '#4F46E5', Other: '#64748B' }
      : { M4A: '#60A5FA', MP3: '#FBBF24', FLAC: '#2DD4BF', WAV: '#818CF8', Other: '#94A3B8' };

    const total = Math.max(1, tracks.length);
    return Object.entries(counts)
      .filter(([, count]) => count > 0)
      .map(([name, count]) => ({
        name,
        count,
        pct: Math.round((count / total) * 100),
        color: palette[name],
      }))
      .sort((a, b) => b.count - a.count);
  }, [tracks, isLight]);

  const size = 148;
  const stroke = 16;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const totalTracks = Math.max(1, tracks.length);

  let cumulativeOffset = 0;

  return (
    <div
      className={`rounded-3xl p-5 sm:p-6 backdrop-blur-xl transition-colors flex flex-col justify-between ${
        isLight
          ? 'bg-white/55 border border-white/70 shadow-[0_12px_32px_rgba(31,38,135,0.06)]'
          : 'bg-white/[0.06] border border-white/[0.12] shadow-[0_16px_40px_rgba(0,0,0,0.35)]'
      }`}
    >
      <div className="mb-4">
        <h3 className={`text-sm font-semibold tracking-tight ${isLight ? 'text-neutral-900' : 'text-white'}`}>
          Library Formats
        </h3>
        <p className={`text-xs mt-0.5 ${isLight ? 'text-neutral-600' : 'text-white/55'}`}>
          Breakdown across audio containers
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-6 my-auto">
        <div className="relative shrink-0" style={{ width: size, height: size }}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" role="img" aria-label="Library format breakdown">
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)'}
              strokeWidth={stroke}
            />
            {segments.map((seg) => {
              const frac = seg.count / totalTracks;
              const dashLen = Math.max(0, frac * circumference - (segments.length > 1 ? 3 : 0));
              const offset = cumulativeOffset;
              cumulativeOffset += frac * circumference;
              return (
                <circle
                  key={seg.name}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${dashLen} ${circumference}`}
                  strokeDashoffset={-offset}
                  strokeLinecap="round"
                />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
            <span className={`text-2xl font-bold tabular-nums leading-none ${isLight ? 'text-neutral-900' : 'text-white'}`}>
              {tracks.length}
            </span>
            <span className={`text-[11px] mt-1 ${isLight ? 'text-neutral-500' : 'text-white/50'}`}>
              tracks
            </span>
          </div>
        </div>

        <div className="flex-1 w-full space-y-2.5">
          {segments.length === 0 ? (
            <div className={`text-xs ${isLight ? 'text-neutral-500' : 'text-white/45'}`}>
              No tracks available.
            </div>
          ) : (
            segments.map((seg) => (
              <div key={seg.name} className="flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  <span className={`font-medium ${isLight ? 'text-neutral-800' : 'text-white/85'}`}>
                    {seg.name}
                  </span>
                </div>
                <div className={`tabular-nums font-mono text-[11px] shrink-0 ${isLight ? 'text-neutral-600' : 'text-white/60'}`}>
                  {seg.count} · {seg.pct}%
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
