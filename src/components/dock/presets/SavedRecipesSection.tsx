import { BookmarkPlus, Check, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { EDITORIAL_LOOKS } from '../../../config/controls';
import { FILM_STOCK_LIST, FILM_STOCKS } from '../../../engine/filmStocks';
import { useEditorStore } from '../../../state/useEditorStore';
import { Keycap } from '../../Keycap';

interface SavedRecipesSectionProps {
  onPickReference: () => void;
  onDropReference: (file: File) => void;
}

export const SavedRecipesSection: React.FC<SavedRecipesSectionProps> = ({
  onPickReference,
  onDropReference,
}) => {
  const [savingOpen, setSavingOpen] = useState(false);
  const [recipeName, setRecipeName] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);
  const [isDraggingRef, setIsDraggingRef] = useState(false);

  const saveInputRef = useRef<HTMLInputElement | null>(null);
  const savedFlashTimerRef = useRef<number | null>(null);

  const activeLook = useEditorStore((s) => s.history.present.activeLook);
  const presetCursor = useEditorStore((s) => s.presetCursor);
  const refThumbUrl = useEditorStore((s) => s.refThumbUrl);
  const refName = useEditorStore((s) => s.refName);
  const refStats = useEditorStore((s) => s.refStats);
  const recipes = useEditorStore((s) => s.recipes);
  const showHints = useEditorStore((s) => s.hintsHeld || s.hintsPinned);

  const setPresetCursor = useEditorStore((s) => s.setPresetCursor);
  const setFocus = useEditorStore((s) => s.setFocus);
  const reapplyReference = useEditorStore((s) => s.reapplyReference);
  const clearReference = useEditorStore((s) => s.clearReference);
  const saveRecipe = useEditorStore((s) => s.saveRecipe);
  const applyRecipe = useEditorStore((s) => s.applyRecipe);
  const deleteRecipe = useEditorStore((s) => s.deleteRecipe);

  const matchIdx = FILM_STOCK_LIST.length + EDITORIAL_LOOKS.length;

  useEffect(() => {
    return () => {
      if (savedFlashTimerRef.current !== null) {
        window.clearTimeout(savedFlashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (savingOpen) {
      requestAnimationFrame(() => saveInputRef.current?.focus());
    }
  }, [savingOpen]);

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = recipeName.trim();
    if (!trimmed) return;
    saveRecipe(trimmed);
    setRecipeName('');
    setSavingOpen(false);
    setSavedFlash(true);
    if (savedFlashTimerRef.current !== null) {
      window.clearTimeout(savedFlashTimerRef.current);
    }
    savedFlashTimerRef.current = window.setTimeout(() => {
      setSavedFlash(false);
      savedFlashTimerRef.current = null;
    }, 1400);
  };

  return (
    <div className="border-t border-white/[0.08] pt-4">
      <div className="mb-2.5 flex items-baseline justify-between">
        <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-white/40 uppercase">
          Saved &amp; Match
        </span>
        <button
          type="button"
          onClick={() => setSavingOpen((v) => !v)}
          className="flex items-center gap-1 text-[11.5px] font-medium text-white/55 transition-colors duration-150 hover:text-white"
        >
          {savedFlash ? (
            <>
              <Check className="h-3 w-3" />
              <span>Saved</span>
            </>
          ) : (
            <>
              <Plus className="h-3 w-3" />
              <span>Save Current</span>
            </>
          )}
        </button>
      </div>

      {savingOpen && (
        <form onSubmit={handleSaveSubmit} className="animate-dx-in mb-3 flex items-center gap-1.5">
          <input
            ref={saveInputRef}
            type="text"
            value={recipeName}
            onChange={(e) => setRecipeName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setSavingOpen(false);
              }
            }}
            placeholder="Preset name…"
            className="h-8 min-w-0 flex-1 rounded-[2px] border border-white/[0.16] bg-black px-2.5 text-[12px] text-white placeholder-white/30 transition-colors focus:border-white/50 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!recipeName.trim()}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-[2px] bg-[#f5f5f5] px-3 text-[12px] font-medium text-black transition-colors hover:bg-white disabled:bg-white/[0.08] disabled:text-white/25"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>
        </form>
      )}

      <div className="grid grid-cols-3 gap-2.5">
        {/* Match Reference Photo square tile */}
        <div
          role="button"
          tabIndex={0}
          data-active={presetCursor === matchIdx}
          onClick={(e) => {
            if (e.detail > 0) e.currentTarget.blur();
            setPresetCursor(matchIdx);
            setFocus({ presetControl: 'look' });
            onPickReference();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              setPresetCursor(matchIdx);
              setFocus({ presetControl: 'look' });
              onPickReference();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDraggingRef(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsDraggingRef(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDraggingRef(false);
            const file = e.dataTransfer.files?.[0];
            if (file?.type.startsWith('image/')) {
              setPresetCursor(matchIdx);
              setFocus({ presetControl: 'look' });
              onDropReference(file);
            }
          }}
          className="group flex cursor-pointer flex-col text-left focus-visible:outline-none"
        >
          <div
            className={`relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-[2px] border transition-all duration-150 ${
              isDraggingRef || activeLook === 'reference'
                ? 'border-white ring-[1.5px] ring-white ring-offset-2 ring-offset-black'
                : presetCursor === matchIdx
                  ? 'border-white/50 ring-1 ring-white/45 ring-offset-2 ring-offset-black'
                  : 'border-dashed border-white/[0.15] bg-black group-hover:border-white/40 group-hover:bg-white/[0.03]'
            }`}
          >
            {showHints && presetCursor === matchIdx && (
              <>
                <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
                <Keycap className="absolute top-1.5 right-1.5 z-20">↵</Keycap>
              </>
            )}
            {refThumbUrl ? (
              <img src={refThumbUrl} alt="Reference" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus
                className="h-4 w-4 text-white/45 transition-colors group-hover:text-white"
                strokeWidth={1.5}
              />
            )}
          </div>
          <span
            className={`mt-1.5 truncate text-[11.5px] font-normal transition-colors ${
              presetCursor === matchIdx || activeLook === 'reference'
                ? 'text-[#f5f5f5]'
                : 'text-white/45 group-hover:text-white/85'
            }`}
          >
            {refThumbUrl ? 'Matched' : 'Match'}
          </span>
        </div>

        {/* Saved Recipes */}
        {recipes.map((recipe, idx) => {
          const tileIdx = matchIdx + 1 + idx;
          const isCursor = presetCursor === tileIdx;
          const stockCode =
            recipe.state.filmStock !== 'none'
              ? (FILM_STOCKS[recipe.state.filmStock]?.code ?? 'MY')
              : 'MY';
          return (
            <div
              key={recipe.id}
              data-active={isCursor}
              className="group relative flex flex-col text-left"
            >
              <button
                type="button"
                onClick={() => {
                  setPresetCursor(tileIdx);
                  setFocus({ presetControl: 'look' });
                  applyRecipe(recipe);
                }}
                className="flex flex-col text-left focus-visible:outline-none"
              >
                <div
                  className={`relative flex aspect-square w-full items-center justify-center rounded-[2px] border transition-all duration-150 ${
                    isCursor
                      ? 'border-white bg-[#f5f5f5] text-black ring-1 ring-white/45 ring-offset-2 ring-offset-black'
                      : 'border-white/[0.12] bg-white/[0.02] text-white/85 group-hover:border-white/35 group-hover:bg-white/[0.05]'
                  }`}
                >
                  {showHints && isCursor && (
                    <>
                      <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
                      <Keycap className="absolute top-1.5 right-1.5 z-20">↵</Keycap>
                    </>
                  )}
                  <span className="font-mono text-[15px] font-medium tracking-[0.06em]">
                    {stockCode}
                  </span>
                </div>
                <span
                  className={`mt-1.5 truncate text-[11.5px] font-normal transition-colors ${
                    isCursor ? 'text-[#f5f5f5]' : 'text-white/45 group-hover:text-white/85'
                  }`}
                >
                  {recipe.name}
                </span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteRecipe(recipe.id);
                }}
                title="Delete saved preset"
                aria-label={`Delete ${recipe.name}`}
                className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-[2px] bg-black/85 text-white/55 opacity-0 transition-all hover:bg-white hover:text-black group-hover:opacity-100 focus-visible:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {refStats && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-[2px] border border-white/[0.1] bg-white/[0.02] px-2.5 py-1.5">
          <span className="min-w-0 truncate text-[11.5px] text-white/70">{refName}</span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={reapplyReference}
              className="h-6 rounded-[2px] border border-white/[0.18] bg-black px-2 text-[11px] font-medium text-white/85 transition-colors hover:bg-[#f5f5f5] hover:text-black"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={clearReference}
              title="Clear reference"
              className="flex h-6 w-6 items-center justify-center rounded-[2px] text-white/45 transition-colors hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
