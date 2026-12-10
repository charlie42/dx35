import { useCallback, useEffect, useRef, useState } from 'react';
import { StudioDock } from './components/dock/StudioDock';
import { TopBar } from './components/layout/TopBar';
import { PrecisionScrubber } from './components/PrecisionScrubber';
import { CanvasStage } from './components/stage/CanvasStage';
import { resolveActiveControl } from './config/controls';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePhotoEngine } from './hooks/usePhotoEngine';
import { useEditorStore } from './state/useEditorStore';
import { clamp } from './utils/math';

export function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const refInputRef = useRef<HTMLInputElement | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const hasImage = useEditorStore((s) => s.hasImage);
  const imageName = useEditorStore((s) => s.imageName);
  const editState = useEditorStore((s) => s.history.present);
  const focus = useEditorStore((s) => s.focus);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const pushSnapshot = useEditorStore((s) => s.pushSnapshot);
  const updateEditState = useEditorStore((s) => s.updateEditState);
  const flashScrubHud = useEditorStore((s) => s.flashScrubHud);

  const {
    canvasRef,
    stageRef,
    displaySize,
    imageSize,
    rawImageSize,
    orientedImageSize,
    openPhotoFile,
    loadSamplePhoto,
    openReferenceFile,
    importLutFile,
    exportPhoto,
    copyPhotoToClipboard,
    sampleEyedropperAtClientPoint,
    updateLightPinFromClientPoint,
    getOrientedGrayBuffer,
    runAutoPerspective,
    clearAiCache,
  } = usePhotoEngine(zoom);

  // Reset zoom & pan cleanly whenever a new photo is loaded
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset viewport when image changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [imageName, rawImageSize.w, rawImageSize.h]);

  const handleZoomChange = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    setZoom(nextZoom);
    setPan(nextZoom <= 1.001 ? { x: 0, y: 0 } : nextPan);
  }, []);

  const handleToggleZoom = useCallback(
    (clientX?: number, clientY?: number) => {
      if (zoom > 1.01) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      const targetZoom = 2;
      const stage = stageRef.current;
      if (stage && clientX !== undefined && clientY !== undefined) {
        const rect = stage.getBoundingClientRect();
        const dx = clientX - (rect.left + rect.width / 2);
        const dy = clientY - (rect.top + rect.height / 2);
        const maxX = Math.max(0, (displaySize.w * targetZoom - rect.width) / 2 + 48);
        const maxY = Math.max(0, (displaySize.h * targetZoom - rect.height) / 2 + 48);
        setPan({
          x: clamp(-dx * (targetZoom - 1), -maxX, maxX),
          y: clamp(-dy * (targetZoom - 1), -maxY, maxY),
        });
      } else {
        setPan({ x: 0, y: 0 });
      }
      setZoom(targetZoom);
    },
    [displaySize.h, displaySize.w, stageRef, zoom]
  );

  const triggerPhotoPicker = useCallback(() => fileInputRef.current?.click(), []);
  const triggerReferencePicker = useCallback(() => refInputRef.current?.click(), []);
  const closeExportMenu = useCallback(() => setExportMenuOpen(false), []);
  const toggleExportMenu = useCallback(() => setExportMenuOpen((v) => !v), []);

  useKeyboardShortcuts({
    stageRef,
    openPhotoFile,
    triggerReferencePicker,
    onToggleZoom: handleToggleZoom,
    onCopyClipboard: () => void copyPhotoToClipboard(),
    onToggleExportMenu: toggleExportMenu,
    onEscape: closeExportMenu,
  });

  const activeControl = resolveActiveControl(editState, focus);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-black text-[#f5f5f5]">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openPhotoFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={refInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openReferenceFile(f);
          e.target.value = '';
        }}
      />

      <TopBar
        exportMenuOpen={exportMenuOpen}
        imageSize={imageSize}
        onExportMenuOpenChange={setExportMenuOpen}
        onOpenPhoto={triggerPhotoPicker}
        onExport={(format) => void exportPhoto(format)}
        onCopyClipboard={() => void copyPhotoToClipboard()}
      />

      {/* 3-Column Full-Height Pure-Black Studio: [Left Optical Scrubber] [Center Photo] [Right Studio Dock] */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-black md:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
          {hasImage && (
            <div className="flex h-full shrink-0">
              {activeControl ? (
                <PrecisionScrubber
                  label={activeControl.label}
                  contextLabel={activeControl.contextLabel}
                  value={activeControl.value}
                  min={activeControl.min}
                  max={activeControl.max}
                  step={activeControl.step}
                  nudgeStep={activeControl.keyStep}
                  fineStep={activeControl.fineStep}
                  defaultValue={activeControl.defaultValue}
                  spectrum={activeControl.spectrum}
                  format={activeControl.format}
                  showHints={showHints}
                  onInteractionStart={pushSnapshot}
                  onScrubFeedback={flashScrubHud}
                  onChange={(v) => updateEditState((prev) => activeControl.apply(prev, v))}
                />
              ) : (
                <PrecisionScrubber
                  label={
                    focus.mode === 'adjust' && focus.adjustTool === 'light'
                      ? 'Light Off'
                      : 'Strength'
                  }
                  value={0}
                  min={0}
                  max={1}
                  defaultValue={0}
                  format={() => '—'}
                  disabled
                  onChange={() => {}}
                />
              )}
            </div>
          )}

          <CanvasStage
            stageRef={stageRef}
            canvasRef={canvasRef}
            displaySize={displaySize}
            rawImageSize={rawImageSize}
            orientedImageSize={orientedImageSize}
            zoom={zoom}
            pan={pan}
            onZoomChange={handleZoomChange}
            onPanChange={setPan}
            onToggleZoom={handleToggleZoom}
            onChoosePhoto={triggerPhotoPicker}
            onLoadSample={loadSamplePhoto}
            onDropImage={(file) => void openPhotoFile(file)}
            onDropLut={(file) => void importLutFile(file)}
            onCanvasClick={(e) => sampleEyedropperAtClientPoint(e.clientX, e.clientY)}
            onMoveLightPin={updateLightPinFromClientPoint}
            getOrientedGrayBuffer={getOrientedGrayBuffer}
          />
        </div>

        {hasImage && (
          <StudioDock
            onImportLut={(file) => void importLutFile(file)}
            onPickReference={triggerReferencePicker}
            onDropReference={(file) => void openReferenceFile(file)}
            onAutoPerspective={(mode) => void runAutoPerspective(mode)}
            onClearAiCache={() => void clearAiCache()}
          />
        )}
      </div>
    </div>
  );
}

export default App;
