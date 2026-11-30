// A draggable divider between two panels (cursor: col-resize), with an optional button in its middle.
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function ResizeHandle({ label, onDrag, onDragEnd, onReset, active, toggle }: {
  label: string;
  /** Pointer x (px from the window's left edge) while dragging, after a few pixels of movement. */
  onDrag: (clientX: number) => void;
  onDragEnd: () => void;
  /** Double-click: back to the default width. */
  onReset?: () => void;
  /** True while this divider is being dragged. */
  active?: boolean;
  /** Button in the middle of the divider. align "left" keeps it inside the area to the left (at the window edge). */
  toggle?: { icon: ReactNode; title: string; onClick: () => void; align?: 'center' | 'left' };
}) {
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId); // keeps receiving moves over the PDF and outside the window
    const x0 = e.clientX;
    let moved = false;
    document.body.classList.add('resizing');
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      onDrag(ev.clientX);
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      document.body.classList.remove('resizing');
      if (moved) onDragEnd();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  return (
    <div className="relative z-30 w-0 shrink-0">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        title="Drag to resize · double-click to reset"
        onPointerDown={start}
        onDoubleClick={onReset}
        className="group/handle absolute inset-y-0 -left-1.5 w-3 cursor-col-resize touch-none"
      >
        <div className={cn('absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors group-hover/handle:bg-primary/50', active && 'bg-primary/70')} />
        {toggle && (
          <button
            type="button"
            title={toggle.title}
            aria-label={toggle.title}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={toggle.onClick}
            className={cn(
              'absolute top-1/2 flex h-9 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md border bg-background text-muted-foreground shadow-sm transition hover:border-primary/50 hover:text-foreground [&_svg]:size-4',
              toggle.align === 'left' ? 'right-1/2' : 'left-1/2 -translate-x-1/2',
            )}
          >
            {toggle.icon}
          </button>
        )}
      </div>
    </div>
  );
}
