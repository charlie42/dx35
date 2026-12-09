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
    <div className="border-t border-white/15 pt-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[12px] font-medium text-white/50">Saved & Match</span>
        <button
          type="button"
          onClick={() => setSavingOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[12px] font-semibold text-white/75 transition-colors hover:text-white"
        >
          {savedFlash ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>Saved</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              <span>Save Current</span>
            </>
          )}
        </button>
      </div>

      {savingOpen && (
        <form onSubmit={handleSaveSubmit} className="mb-4 flex items-center gap-2">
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
            className="h-11 min-w-0 flex-1 border border-white/30 bg-black px-3 text-[13px] text-white placeholder-white/40 focus:border-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={!recipeName.trim()}
            className="flex h-11 shrink-0 items-center gap-1.5 border border-white bg-white px-4 text-[13px] font-semibold text-black disabled:border-white/15 disabled:bg-black disabled:text-white/25"
          >
            <BookmarkPlus className="h-4 w-4" />
            <span>Save</span>
          </button>
        </form>
      )}

      <div className="grid grid-cols-3 gap-3">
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
          className="group flex cursor-pointer flex-col text-left"
        >
          <div
            className={`relative flex aspect-square w-full items-center justify-center overflow-hidden border transition-all ${
              isDraggingRef || activeLook === 'reference'
                ? 'border-white ring-2 ring-white ring-offset-2 ring-offset-black'
                : presetCursor === matchIdx
                  ? 'border-white/70 ring-1 ring-white/60 ring-offset-2 ring-offset-black'
                  : 'border-dashed border-white/30 bg-black group-hover:border-white'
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
                className="h-6 w-6 text-white/60 group-hover:text-white"
                strokeWidth={1.6}
              />
            )}
          </div>
          <span
            className={`mt-2 truncate text-[13px] font-medium ${
              presetCursor === matchIdx || activeLook === 'reference'
                ? 'text-white'
                : 'text-white/55 group-hover:text-white/90'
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
                className="flex flex-col text-left"
              >
                <div
                  className={`relative flex aspect-square w-full items-center justify-center border transition-all ${
                    isCursor
                      ? 'border-white bg-white text-black ring-1 ring-white/60 ring-offset-2 ring-offset-black'
                      : 'border-white/30 bg-black text-white group-hover:border-white'
                  }`}
                >
                  {showHints && isCursor && (
                    <>
                      <Keycap className="absolute top-1.5 left-1.5 z-20">← →</Keycap>
                      <Keycap className="absolute top-1.5 right-1.5 z-20">↵</Keycap>
                    </>
                  )}
                  <span className="font-mono text-[18px] font-semibold tracking-[0.04em]">
                    {stockCode}
                  </span>
                </div>
                <span
                  className={`mt-2 truncate text-[13px] font-medium ${
                    isCursor ? 'text-white' : 'text-white/55 group-hover:text-white/90'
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
                className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center bg-black/80 text-white/60 opacity-0 transition-opacity hover:bg-white hover:text-black group-hover:opacity-100 focus-visible:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {refStats && (
        <div className="mt-3 flex items-center justify-between gap-2 border border-white/20 bg-black px-3 py-2">
          <span className="min-w-0 truncate text-[12px] font-medium text-white/80">{refName}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={reapplyReference}
              className="h-8 border border-white/30 bg-black px-2.5 text-[12px] font-semibold text-white hover:bg-white hover:text-black"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={clearReference}
              title="Clear reference"
              className="flex h-8 w-8 items-center justify-center text-white/55 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
