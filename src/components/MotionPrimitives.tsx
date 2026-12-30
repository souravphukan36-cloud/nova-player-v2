import React, { useEffect, useRef, useState } from 'react';
import { Check, Heart, Loader2 } from 'lucide-react';

/**
 * 4. Toggle Squash — elastic spring switch using GPU-only transform animation.
 */
interface ToggleSquashProps {
  checked: boolean;
  onChange: () => void;
  activeClass: string;
  inactiveClass: string;
  ariaLabel?: string;
}

export const ToggleSquash: React.FC<ToggleSquashProps> = ({
  checked,
  onChange,
  activeClass,
  inactiveClass,
  ariaLabel,
}) => {
  const [pulseKey, setPulseKey] = useState(0);

  const handleClick = () => {
    setPulseKey((k) => k + 1);
    onChange();
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={handleClick}
      className={`w-11 h-6 rounded-full transition-colors duration-200 relative p-0.5 active:scale-95 shrink-0 ${
        checked ? activeClass : inactiveClass
      }`}
    >
      <div
        className={`w-5 h-5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      >
        <div
          key={pulseKey}
          className={`w-5 h-5 rounded-full bg-white shadow ${
            pulseKey > 0 ? 'nova-toggle-squash' : ''
          }`}
        />
      </div>
    </button>
  );
};

/**
 * 10. Liquid Heart — spring pop + 4 GPU droplet particles when liked.
 */
interface LiquidHeartProps {
  liked: boolean;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
  sizeClass?: string;
  className?: string;
  inactiveClass?: string;
  title?: string;
}

const DROP_VECTORS: Array<[string, string]> = [
  ['-9px', '-10px'],
  ['9px', '-10px'],
  ['-11px', '3px'],
  ['11px', '3px'],
];

export const LiquidHeart: React.FC<LiquidHeartProps> = ({
  liked,
  onToggle,
  sizeClass = 'w-4 h-4',
  className = 'p-2 rounded-full',
  inactiveClass = 'text-slate-400 hover:text-rose-500',
  title = 'Toggle Favorite',
}) => {
  const [burstKey, setBurstKey] = useState(0);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!liked) {
      setBurstKey((k) => k + 1);
    }
    onToggle(e);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title={title}
      aria-label={title}
      aria-pressed={liked}
      className={`relative inline-flex items-center justify-center transition-colors active:scale-90 ${className} ${
        liked ? 'text-rose-500' : inactiveClass
      }`}
    >
      {burstKey > 0 && liked && (
        <span key={burstKey} className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {DROP_VECTORS.map(([dx, dy], i) => (
            <span
              key={i}
              className="nova-heart-drop"
              style={{ '--dx': dx, '--dy': dy } as React.CSSProperties}
            />
          ))}
        </span>
      )}
      <Heart
        key={liked ? `on-${burstKey}` : 'off'}
        className={`${sizeClass} transition-transform duration-200 ${
          liked ? `fill-current ${burstKey > 0 ? 'nova-heart-pop' : ''}` : ''
        }`}
      />
    </button>
  );
};

/**
 * 6. Magnetic Button — direct-DOM transform pull on fine-pointer desktop devices only.
 * Zero React re-renders per pointer frame, zero overhead on mobile touch devices.
 */
interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  strength?: number;
}

export const MagneticButton: React.FC<MagneticButtonProps> = ({
  strength = 0.22,
  className = '',
  style,
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}) => {
  const ref = useRef<HTMLButtonElement>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerMove?.(e);
    if (e.pointerType !== 'mouse' || !ref.current || rest.disabled) return;
    const rect = ref.current.getBoundingClientRect();
    const x = (e.clientX - (rect.left + rect.width / 2)) * strength;
    const y = (e.clientY - (rect.top + rect.height / 2)) * strength;
    ref.current.style.transition = 'transform 90ms ease-out';
    ref.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerLeave?.(e);
    if (!ref.current) return;
    ref.current.style.transition = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
    ref.current.style.transform = 'translate3d(0, 0, 0)';
  };

  return (
    <button
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={className}
      style={style}
      {...rest}
    >
      {children}
    </button>
  );
};

/**
 * 8. Velocity Tilt Card — lightweight direct-DOM 3D perspective tilt on mouse devices.
 * Leaves mobile scrolling untouched at 60/120fps.
 */
interface VelocityTiltCardProps {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  onClick?: () => void;
}

export const VelocityTiltCard: React.FC<VelocityTiltCardProps> = ({
  children,
  className = '',
  maxTilt = 6,
  onClick,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const lastPosRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;

    const now = performance.now();
    let boost = 1;
    if (lastPosRef.current) {
      const dt = Math.max(8, now - lastPosRef.current.t);
      const speed = Math.hypot(e.clientX - lastPosRef.current.x, e.clientY - lastPosRef.current.y) / dt;
      boost = Math.min(1.45, 1 + speed * 0.25);
    }
    lastPosRef.current = { x: e.clientX, y: e.clientY, t: now };

    const rotY = Math.max(-maxTilt, Math.min(maxTilt, nx * maxTilt * 2 * boost));
    const rotX = Math.max(-maxTilt, Math.min(maxTilt, -ny * maxTilt * 2 * boost));
    ref.current.style.transition = 'transform 110ms ease-out';
    ref.current.style.transform = `perspective(700px) rotateX(${rotX.toFixed(1)}deg) rotateY(${rotY.toFixed(1)}deg) scale3d(1.015, 1.015, 1)`;
  };

  const handlePointerLeave = () => {
    lastPosRef.current = null;
    if (!ref.current) return;
    ref.current.style.transition = 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)';
    ref.current.style.transform = 'perspective(700px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
  };

  return (
    <div
      ref={ref}
      onClick={onClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={className}
    >
      {children}
    </div>
  );
};

/**
 * 9. Hold to Confirm — pure GPU scaleX fill sweep + single timeout (no setInterval).
 */
interface HoldToConfirmButtonProps {
  onConfirm: () => void;
  holdMs?: number;
  disabled?: boolean;
  className?: string;
  fillClassName?: string;
  title?: string;
  children: React.ReactNode;
  confirmLabel?: string;
}

export const HoldToConfirmButton: React.FC<HoldToConfirmButtonProps> = ({
  onConfirm,
  holdMs = 950,
  disabled = false,
  className = '',
  fillClassName = 'bg-rose-500/35',
  title = 'Hold to confirm',
  children,
  confirmLabel = 'Keep holding...',
}) => {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);

  const cancelHold = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => () => cancelHold(), []);

  const startHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.stopPropagation();
    firedRef.current = false;
    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      firedRef.current = true;
      setHolding(false);
      timerRef.current = null;
      onConfirm();
    }, holdMs);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative overflow-hidden select-none touch-none ${className}`}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-0 origin-left pointer-events-none ${fillClassName}`}
        style={{
          transform: holding ? 'scaleX(1)' : 'scaleX(0)',
          transition: holding ? `transform ${holdMs}ms linear` : 'transform 160ms ease-out',
        }}
      />
      <span className="relative z-10 inline-flex items-center justify-center gap-1.5 w-full">
        {holding ? confirmLabel : children}
      </span>
    </button>
  );
};

/**
 * 7. Button to Progress — morphs into an inline progress pill while busy and checks off when done.
 */
interface ProgressActionButtonProps {
  busy: boolean;
  done?: boolean;
  progress?: number | null; // 0..100 when determinate
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  barClassName?: string;
  idleContent: React.ReactNode;
  busyLabel?: string;
  doneLabel?: string;
}

export const ProgressActionButton: React.FC<ProgressActionButtonProps> = ({
  busy,
  done = false,
  progress = null,
  onClick,
  disabled = false,
  className = '',
  barClassName = 'bg-white/30',
  idleContent,
  busyLabel = 'Working...',
  doneLabel = 'Done',
}) => {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={onClick}
      className={`relative overflow-hidden transition-all duration-200 ${
        done ? '!bg-emerald-500 !text-white' : ''
      } ${className}`}
    >
      {busy && (
        <span
          aria-hidden="true"
          className={`absolute inset-0 origin-left pointer-events-none ${
            progress !== null ? 'transition-transform duration-200' : 'nova-progress-bar-indeterminate'
          } ${barClassName}`}
          style={
            progress !== null
              ? { transform: `scaleX(${Math.max(0.06, Math.min(1, progress / 100))})` }
              : undefined
          }
        />
      )}
      <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
        {done ? (
          <>
            <Check className="w-3.5 h-3.5" />
            <span>{doneLabel}</span>
          </>
        ) : busy ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{progress !== null ? `${Math.round(progress)}%` : busyLabel}</span>
          </>
        ) : (
          idleContent
        )}
      </span>
    </button>
  );
};

/**
 * 5. Origin-aware Menu — pops from the exact trigger corner using GPU scale3d.
 */
interface OriginMenuProps {
  origin?: string;
  className?: string;
  children: React.ReactNode;
}

export const OriginMenu: React.FC<OriginMenuProps> = ({
  origin = 'top right',
  className = '',
  children,
}) => (
  <div
    className={`nova-origin-menu ${className}`}
    style={{ transformOrigin: origin }}
  >
    {children}
  </div>
);

/**
 * 2. Skeleton Handoff Rows — lightweight shimmer rows shown while tracks load.
 */
interface SkeletonSongRowsProps {
  count?: number;
  isLight?: boolean;
}

export const SkeletonSongRows: React.FC<SkeletonSongRowsProps> = ({
  count = 5,
  isLight = false,
}) => {
  const base = isLight ? 'bg-slate-900/[0.08]' : 'bg-white/[0.09]';
  const row = isLight
    ? 'bg-white/45 border border-white/70'
    : 'bg-white/[0.05] border border-white/[0.09]';

  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading songs">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className={`flex items-center justify-between p-2.5 rounded-2xl ${row}`}
        >
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className={`w-11 h-11 rounded-xl shrink-0 nova-skeleton ${base}`} />
            <div className="space-y-2 flex-1 min-w-0">
              <div className={`h-3 w-3/5 rounded-full nova-skeleton ${base}`} />
              <div className={`h-2.5 w-2/5 rounded-full nova-skeleton ${base}`} />
            </div>
          </div>
          <div className={`h-3 w-8 rounded-full nova-skeleton ${base}`} />
        </div>
      ))}
    </div>
  );
};
