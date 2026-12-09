import { useCallback, useRef, useState } from 'react';
import { StudioDock } from './components/dock/StudioDock';
import { TopBar } from './components/layout/TopBar';
import { PrecisionScrubber } from './components/PrecisionScrubber';
import { CanvasStage } from './components/stage/CanvasStage';
import { resolveActiveControl } from './config/controls';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { usePhotoEngine } from './hooks/usePhotoEngine';
import { useEditorStore } from './state/useEditorStore';

export function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const refInputRef = useRef<HTMLInputElement | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const hasImage = useEditorStore((s) => s.hasImage);
  const editState = useEditorStore((s) => s.history.present);
  const focus = useEditorStore((s) => s.focus);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);
  const pushSnapshot = useEditorStore((s) => s.pushSnapshot);
  const updateEditState = useEditorStore((s) => s.updateEditState);

  const {
    canvasRef,
    stageRef,
    displaySize,
    openPhotoFile,
    loadSamplePhoto,
    openReferenceFile,
    importLutFile,
    exportPhoto,
    sampleEyedropperAtClientPoint,
    updateLightPinFromClientPoint,
  } = usePhotoEngine();

  const triggerPhotoPicker = useCallback(() => fileInputRef.current?.click(), []);
  const triggerReferencePicker = useCallback(() => refInputRef.current?.click(), []);
  const closeExportMenu = useCallback(() => setExportMenuOpen(false), []);

  useKeyboardShortcuts({
    stageRef,
    openPhotoFile,
    triggerReferencePicker,
    onEscape: closeExportMenu,
  });

  const activeControl = resolveActiveControl(editState, focus);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-black text-white">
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
        onExportMenuOpenChange={setExportMenuOpen}
        onOpenPhoto={triggerPhotoPicker}
        onExport={(format) => void exportPhoto(format)}
      />

      {/* 3-Column Full-Height Pure-Black Studio: [Left Vertical Slider] [Center Photo] [Right VSCO Tiles] */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-black md:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
          {hasImage && (
            <div className="flex h-full shrink-0">
              {activeControl ? (
                <PrecisionScrubber
                  label={activeControl.label}
                  value={activeControl.value}
                  min={activeControl.min}
                  max={activeControl.max}
                  step={activeControl.step}
                  nudgeStep={activeControl.keyStep}
                  fineStep={activeControl.fineStep}
                  defaultValue={activeControl.defaultValue}
                  hueSpectrum={activeControl.hueSpectrum}
                  format={activeControl.format}
                  showHints={showHints}
                  onInteractionStart={pushSnapshot}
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
            onChoosePhoto={triggerPhotoPicker}
            onLoadSample={loadSamplePhoto}
            onDropImage={(file) => void openPhotoFile(file)}
            onDropLut={(file) => void importLutFile(file)}
            onCanvasClick={(e) => sampleEyedropperAtClientPoint(e.clientX, e.clientY)}
            onMoveLightPin={updateLightPinFromClientPoint}
          />
        </div>

        {hasImage && (
          <StudioDock
            onImportLut={(file) => void importLutFile(file)}
            onPickReference={triggerReferencePicker}
            onDropReference={(file) => void openReferenceFile(file)}
          />
        )}
      </div>
    </div>
  );
}

export default App;
