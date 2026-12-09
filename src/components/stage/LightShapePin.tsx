import type React from 'react';
import { useEffect, useState } from 'react';
import { useEditorStore } from '../../state/useEditorStore';

interface LightShapePinProps {
  onMovePointer: (clientX: number, clientY: number) => void;
}

export const LightShapePin: React.FC<LightShapePinProps> = ({ onMovePointer }) => {
  const [dragging, setDragging] = useState(false);
  const x = useEditorStore((s) => s.history.present.lightShape.x);
  const y = useEditorStore((s) => s.history.present.lightShape.y);
  const pushSnapshot = useEditorStore((s) => s.pushSnapshot);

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

  return (
    <div
      onPointerDown={(e) => {
        e.stopPropagation();
        pushSnapshot();
        setDragging(true);
      }}
      title="Drag to reposition light shaping"
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
      }}
      className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing"
    >
      <div className="flex h-8 w-8 items-center justify-center border-2 border-white bg-black/50">
        <div className="h-2 w-2 bg-white" />
      </div>
    </div>
  );
};
