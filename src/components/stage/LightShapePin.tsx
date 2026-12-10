import type React from 'react';
import { useEffect, useState } from 'react';
import { useEditorStore } from '../../state/useEditorStore';

interface LightShapePinProps {
  zoom?: number;
  onMovePointer: (clientX: number, clientY: number) => void;
}

export const LightShapePin: React.FC<LightShapePinProps> = ({ zoom = 1, onMovePointer }) => {
  const [dragging, setDragging] = useState(false);
  const x = useEditorStore((s) => s.history.present.lightShape.x);
  const y = useEditorStore((s) => s.history.present.lightShape.y);
  const crop = useEditorStore((s) => s.history.present.geometry.crop);
  const pushSnapshot = useEditorStore((s) => s.pushSnapshot);

  // Light shape coordinates live in rectified space; map into the visible cropped canvas
  const viewX = (x - crop.x) / Math.max(crop.w, 1e-4);
  const viewY = (y - crop.y) / Math.max(crop.h, 1e-4);
  const isVisible = viewX >= -0.05 && viewX <= 1.05 && viewY >= -0.05 && viewY <= 1.05;

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => onMovePointer(e.clientX, e.clientY);
    const onUp = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging, onMovePointer]);

  if (!isVisible) return null;

  return (
    <div
      onPointerDown={(e) => {
        e.stopPropagation();
        pushSnapshot();
        setDragging(true);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      title="Drag to reposition light shaping"
      style={{
        left: `${viewX * 100}%`,
        top: `${viewY * 100}%`,
        transform: `translate(-50%, -50%) scale(${1 / zoom})`,
      }}
      className="absolute cursor-grab active:cursor-grabbing"
    >
      <div className="relative flex h-8 w-8 items-center justify-center rounded-full border border-white/85 bg-black/30 shadow-[0_0_12px_rgba(0,0,0,0.75)] backdrop-blur-[1px]">
        <span className="pointer-events-none absolute -top-1.5 h-1.5 w-px bg-white/85" />
        <span className="pointer-events-none absolute -bottom-1.5 h-1.5 w-px bg-white/85" />
        <span className="pointer-events-none absolute -left-1.5 h-px w-1.5 bg-white/85" />
        <span className="pointer-events-none absolute -right-1.5 h-px w-1.5 bg-white/85" />
        <div className="h-1.5 w-1.5 rounded-full bg-white" />
      </div>
    </div>
  );
};
