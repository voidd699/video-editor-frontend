import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { EasingId, EasingSpec, getEasingFn, clamp01 } from '../utils/easing';

interface EasingPickerProps {
  value: EasingSpec;
  onChange: (spec: EasingSpec) => void;
  label?: string;
}

const EASING_PRESETS: Array<{ id: EasingId; label: string }> = [
  { id: 'linear', label: 'Linear' },
  { id: 'easeIn', label: 'Ease In (Quad)' },
  { id: 'easeOut', label: 'Ease Out (Quad)' },
  { id: 'easeInOut', label: 'Ease In Out (Quad)' },
  { id: 'easeInCubic', label: 'Ease In (Cubic)' },
  { id: 'easeOutCubic', label: 'Ease Out (Cubic)' },
  { id: 'easeInOutCubic', label: 'Ease In Out (Cubic)' },
  { id: 'easeInExpo', label: 'Ease In (Expo)' },
  { id: 'easeOutExpo', label: 'Ease Out (Expo)' },
  { id: 'easeInOutExpo', label: 'Ease In Out (Expo)' },
  { id: 'easeOutBack', label: 'Ease Out Back (Overshoot)' },
  { id: 'bezier', label: 'Custom Cubic Bezier' }
];

function buildCurvePath(spec: EasingSpec, width: number, height: number, pad = 2): string {
  const fn = getEasingFn(spec);
  const w = width - pad * 2;
  const h = height - pad * 2;
  const pts: string[] = [];
  const samples = 24;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const yVal = fn(t);
    const px = pad + t * w;
    const py = pad + (1 - yVal) * h;
    pts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
  }
  return pts.join(' ');
}

const CurveThumbnail: React.FC<{ spec: EasingSpec }> = ({ spec }) => {
  const path = buildCurvePath(spec, 22, 16, 2);
  return (
    <svg width={22} height={16} viewBox="0 0 22 16" className="shrink-0 overflow-visible">
      <line x1={2} y1={14} x2={20} y2={2} stroke="rgba(255,255,255,0.12)" strokeWidth={1} />
      <path d={path} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
    </svg>
  );
};

const BezierEditor: React.FC<{
  bezier: [number, number, number, number];
  onChange: (next: [number, number, number, number]) => void;
}> = ({ bezier, onChange }) => {
  const [x1, y1, x2, y2] = bezier;
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<1 | 2 | null>(null);
  const [dotT, setDotT] = useState(0);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const loop = (now: number) => {
      const cycle = ((now - start) % 1600) / 1600;
      setDotT(cycle);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const SIZE = 150;
  const PAD = 20;
  const INNER = SIZE - PAD * 2;

  const toSvgX = (x: number) => PAD + x * INNER;
  const toSvgY = (y: number) => PAD + (1 - y) * INNER;

  const updateFromPointer = (clientX: number, clientY: number, handle: 1 | 2) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const nx = clamp01((clientX - rect.left - PAD) / INNER);
    const ny = Math.max(-0.6, Math.min(1.6, 1 - (clientY - rect.top - PAD) / INNER));
    const rx = Math.round(nx * 100) / 100;
    const ry = Math.round(ny * 100) / 100;
    if (handle === 1) onChange([rx, ry, x2, y2]);
    else onChange([x1, y1, rx, ry]);
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => updateFromPointer(e.clientX, e.clientY, dragging);
    const onUp = () => setDragging(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, x1, y1, x2, y2]);

  const fn = getEasingFn({ id: 'bezier', bezier });
  const dotY = fn(dotT);
  const curvePath = buildCurvePath({ id: 'bezier', bezier }, SIZE, SIZE, PAD);

  const handleNum = (idx: 0 | 1 | 2 | 3, raw: string) => {
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) return;
    const next: [number, number, number, number] = [x1, y1, x2, y2];
    next[idx] = idx === 0 || idx === 2 ? clamp01(parsed) : Math.max(-1, Math.min(2, parsed));
    onChange(next);
  };

  return (
    <div className="mt-2 p-2.5 rounded-md bg-[#08090a] border border-white/[0.08] space-y-2.5">
      <div className="flex justify-center">
        <svg
          ref={svgRef}
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="bg-[#0f1011] rounded border border-white/[0.08] select-none"
        >
          <rect
            x={PAD}
            y={PAD}
            width={INNER}
            height={INNER}
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeDasharray="3 3"
          />
          <line
            x1={PAD}
            y1={PAD + INNER}
            x2={PAD + INNER}
            y2={PAD}
            stroke="rgba(255,255,255,0.08)"
          />

          <line
            x1={toSvgX(0)}
            y1={toSvgY(0)}
            x2={toSvgX(x1)}
            y2={toSvgY(y1)}
            stroke="#6366f1"
            strokeWidth={1.2}
          />
          <line
            x1={toSvgX(1)}
            y1={toSvgY(1)}
            x2={toSvgX(x2)}
            y2={toSvgY(y2)}
            stroke="#02b8cc"
            strokeWidth={1.2}
          />

          <path d={curvePath} fill="none" stroke="#ffffff" strokeWidth={2} strokeLinecap="round" />

          <circle cx={toSvgX(dotT)} cy={toSvgY(dotY)} r={3.5} fill="#e4f222" />

          <circle
            cx={toSvgX(x1)}
            cy={toSvgY(y1)}
            r={5.5}
            fill="#6366f1"
            stroke="#ffffff"
            strokeWidth={1.5}
            className="cursor-grab active:cursor-grabbing"
            onMouseDown={(e) => {
              e.stopPropagation();
              setDragging(1);
            }}
          />
          <circle
            cx={toSvgX(x2)}
            cy={toSvgY(y2)}
            r={5.5}
            fill="#02b8cc"
            stroke="#ffffff"
            strokeWidth={1.5}
            className="cursor-grab active:cursor-grabbing"
            onMouseDown={(e) => {
              e.stopPropagation();
              setDragging(2);
            }}
          />
        </svg>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {(
          [
            { label: 'x1', idx: 0 as const, val: x1, min: 0, max: 1 },
            { label: 'y1', idx: 1 as const, val: y1, min: -1, max: 2 },
            { label: 'x2', idx: 2 as const, val: x2, min: 0, max: 1 },
            { label: 'y2', idx: 3 as const, val: y2, min: -1, max: 2 }
          ]
        ).map((item) => (
          <label key={item.label} className="flex flex-col text-[10px] font-mono text-[#8a8f98]">
            <span className="mb-0.5">{item.label}</span>
            <input
              type="number"
              step="0.05"
              min={item.min}
              max={item.max}
              value={item.val}
              onChange={(e) => handleNum(item.idx, e.target.value)}
              className="w-full bg-[#161718] border border-white/[0.1] rounded px-1 py-0.5 text-[11px] text-white focus:outline-none focus:border-[#e4f222]"
            />
          </label>
        ))}
      </div>
    </div>
  );
};

export const EasingPicker: React.FC<EasingPickerProps> = ({ value, onChange, label }) => {
  const [isOpen, setIsOpen] = useState(false);
  const currentPreset = EASING_PRESETS.find((p) => p.id === value.id) || EASING_PRESETS[0];
  const currentBezier: [number, number, number, number] = value.bezier ?? [0.25, 0.1, 0.25, 1];

  return (
    <div className="space-y-1.5 relative">
      {label && <span className="text-xs text-[#d0d6e0] block">{label}</span>}

      <button
        type="button"
        onClick={() => setIsOpen((o) => !o)}
        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md bg-[#08090a] border border-white/[0.1] hover:border-white/25 text-xs text-white"
      >
        <span className="flex items-center gap-2 truncate">
          <CurveThumbnail spec={value} />
          <span className="truncate">{currentPreset.label}</span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
      </button>

      {isOpen && (
        <div className="absolute left-0 right-0 z-50 mt-1 max-h-56 overflow-y-auto rounded-md bg-[#161718] border border-white/[0.14] shadow-2xl p-1 space-y-0.5">
          {EASING_PRESETS.map((preset) => {
            const spec: EasingSpec =
              preset.id === 'bezier' ? { id: 'bezier', bezier: currentBezier } : { id: preset.id };
            const active = value.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onChange(spec);
                  setIsOpen(false);
                }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-left ${
                  active
                    ? 'bg-[#e4f222]/15 text-[#e4f222] font-medium'
                    : 'text-[#d0d6e0] hover:bg-white/[0.06]'
                }`}
              >
                <CurveThumbnail spec={spec} />
                <span className="truncate">{preset.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {value.id === 'bezier' && (
        <BezierEditor
          bezier={currentBezier}
          onChange={(nextBezier) => onChange({ id: 'bezier', bezier: nextBezier })}
        />
      )}
    </div>
  );
};
