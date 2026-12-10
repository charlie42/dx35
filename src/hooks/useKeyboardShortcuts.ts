import { type RefObject, useEffect, useRef } from 'react';
import {
  ADJUST_TOOLS,
  CROP_PARAMS,
  EDITORIAL_LOOK_IDS,
  GRAIN_PARAMS,
  getAvailableFilmParams,
  HSL_AXES,
  type LightParam,
  resolveActiveControl,
  SPLIT_CYCLE_ORDER,
  STUDIO_MODES,
} from '../config/controls';
import { FILM_STOCK_LIST } from '../engine/filmStocks';
import { useEditorStore } from '../state/useEditorStore';
import { HSL_BAND_ORDER } from '../types/editor';
import { snapValue } from '../utils/math';

interface KeyboardShortcutsOptions {
  stageRef: RefObject<HTMLDivElement | null>;
  openPhotoFile: (file: File) => Promise<boolean>;
  triggerReferencePicker: () => void;
  onToggleZoom?: () => void;
  onCopyClipboard?: () => void;
  onToggleExportMenu?: () => void;
  onEscape?: () => void;
}

function blurFocusedButton(): void {
  const active = document.activeElement as HTMLElement | null;
  if (active && (active.tagName === 'BUTTON' || active.getAttribute('role') === 'button')) {
    active.blur();
  }
}

function isKeyboardFocusedControl(target: HTMLElement | null): boolean {
  if (!target) return false;
  const isButtonControl = target.tagName === 'BUTTON' || target.getAttribute('role') === 'button';
  if (!isButtonControl) return false;
  try {
    return target.matches(':focus-visible');
  } catch {
    return false;
  }
}

/**
 * Unified spatial keyboard & clipboard controller.
 * Reads live store state via `useEditorStore.getState()` so listeners attach once
 * and never re-subscribe on slider or state updates.
 */
export function useKeyboardShortcuts({
  stageRef,
  openPhotoFile,
  triggerReferencePicker,
  onToggleZoom,
  onCopyClipboard,
  onToggleExportMenu,
  onEscape,
}: KeyboardShortcutsOptions): void {
  const lastKeyHistoryTsRef = useRef(0);
  const callbacksRef = useRef({
    openPhotoFile,
    triggerReferencePicker,
    onToggleZoom,
    onCopyClipboard,
    onToggleExportMenu,
    onEscape,
  });
  callbacksRef.current = {
    openPhotoFile,
    triggerReferencePicker,
    onToggleZoom,
    onCopyClipboard,
    onToggleExportMenu,
    onEscape,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const store = useEditorStore.getState();
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

      if (e.key === 'Escape') {
        if (isTextInput) {
          target.blur();
          return;
        }
        if (store.guidedMode) {
          store.setGuidedMode(false);
          return;
        }
        store.setEyedropperActive(false);
        store.setHintsPinned(false);
        callbacksRef.current.onEscape?.();
        return;
      }

      if (isTextInput || e.defaultPrevented) return;

      // Hold Alt/Option to reveal inline shortcuts next to UI elements
      if (e.key === 'Alt') {
        e.preventDefault();
        store.setHintsHeld(true);
        return;
      }

      // Press ? to toggle inline shortcuts hands-free
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        store.toggleHintsPinned();
        return;
      }

      // Undo / Redo
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }

      if (!store.hasImage) return;

      // Copy graded image to clipboard (Cmd/Ctrl + Shift + C)
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        callbacksRef.current.onCopyClipboard?.();
        return;
      }

      // Toggle export menu (Cmd/Ctrl + E)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        callbacksRef.current.onToggleExportMenu?.();
        return;
      }

      // Never hijack browser/OS shortcuts like Cmd/Ctrl + 0/=/- or Alt/Cmd + ArrowLeft
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Hold Space to compare original
      if (e.code === 'Space') {
        e.preventDefault();
        store.setShowOriginal(true);
        return;
      }

      // Backslash toggles live before/after split curtain (outside Crop mode)
      if (e.key === '\\') {
        if (store.focus.mode === 'crop') return;
        e.preventDefault();
        store.toggleSplitCompare();
        return;
      }

      // Z toggles Fit <-> 2x grain inspection zoom
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        callbacksRef.current.onToggleZoom?.();
        return;
      }

      // Direct 1-2-3 mode switching (Presets · Adjust · Crop)
      if (e.key === '1') {
        e.preventDefault();
        blurFocusedButton();
        store.setFocus({ mode: 'presets' });
        return;
      }
      if (e.key === '2') {
        e.preventDefault();
        blurFocusedButton();
        store.setFocus({ mode: 'adjust' });
        return;
      }
      if (e.key === '3' || e.key.toLowerCase() === 'c') {
        e.preventDefault();
        blurFocusedButton();
        store.setFocus({ mode: 'crop' });
        return;
      }

      // G toggles Guided Upright inside Crop mode
      if (e.key.toLowerCase() === 'g' && store.focus.mode === 'crop') {
        e.preventDefault();
        store.toggleGuidedMode();
        return;
      }

      const { focus, presetCursor, recipes, refStats } = store;
      const editState = store.history.present;

      // Tab toggles Presets/Adjust when focus is on the stage/body; otherwise preserve normal Tab a11y
      if (
        e.key === 'Tab' &&
        (target === document.body ||
          target === document.documentElement ||
          target === stageRef.current)
      ) {
        e.preventDefault();
        const curIdx = STUDIO_MODES.findIndex((m) => m.id === focus.mode);
        const dir = e.shiftKey ? -1 : 1;
        const nextIdx = (curIdx + dir + STUDIO_MODES.length) % STUDIO_MODES.length;
        store.setFocus({ mode: STUDIO_MODES[nextIdx].id });
        return;
      }

      // Left / Right arrows move across the visible square grid
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        blurFocusedButton();
        const dir = e.key === 'ArrowRight' ? 1 : -1;

        if (focus.mode === 'presets') {
          const filmCount = FILM_STOCK_LIST.length;
          const total = filmCount + EDITORIAL_LOOK_IDS.length + 1 + recipes.length;
          const nextIdx = Math.max(0, Math.min(total - 1, presetCursor + dir));
          store.setPresetCursor(nextIdx);
          if (nextIdx !== presetCursor) {
            if (nextIdx < filmCount) {
              // 35mm film stocks preserve edits, safe to live-preview while arrowing
              store.setFocus({ presetControl: 'film' });
              store.selectFilmStock(FILM_STOCK_LIST[nextIdx].id);
            } else {
              // Editorial looks, Match & Recipes overwrite edits — move cursor only, Enter applies
              store.setFocus({ presetControl: 'look' });
            }
          }
          return;
        }

        if (focus.mode === 'adjust') {
          const idx = ADJUST_TOOLS.findIndex((t) => t.id === focus.adjustTool);
          const nextIdx = Math.max(0, Math.min(ADJUST_TOOLS.length - 1, idx + dir));
          store.setFocus({ adjustTool: ADJUST_TOOLS[nextIdx].id });
          return;
        }

        if (focus.mode === 'crop') {
          const idx = CROP_PARAMS.findIndex((p) => p.id === focus.cropParam);
          const nextIdx = Math.max(0, Math.min(CROP_PARAMS.length - 1, idx + dir));
          store.setFocus({ cropParam: CROP_PARAMS[nextIdx].id });
          return;
        }
      }

      // Up / Down arrows (or - / +) adjust the active scrubber value
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === '+' ||
        e.key === '=' ||
        e.key === '-'
      ) {
        const control = resolveActiveControl(editState, focus);
        if (!control) return;
        e.preventDefault();
        const now = Date.now();
        if (now - lastKeyHistoryTsRef.current > 650) {
          store.pushSnapshot();
        }
        lastKeyHistoryTsRef.current = now;
        const dir = e.key === 'ArrowUp' || e.key === '+' || e.key === '=' ? 1 : -1;
        const delta = (e.shiftKey ? control.fineStep : control.keyStep) * dir;
        const nextVal = snapValue(control.value + delta, control.min, control.max, control.step);
        store.updateEditState((prev) => control.apply(prev, nextVal));
        const formatted = control.format
          ? control.format(nextVal)
          : `${nextVal > 0 && control.min < 0 ? '+' : ''}${Math.round(nextVal * 100)}`;
        const hudLabel = control.contextLabel
          ? `${control.contextLabel} · ${control.label}`
          : control.label;
        const span = control.max - control.min || 1;
        const pct = ((nextVal - control.min) / span) * 100;
        const defaultPct = ((control.defaultValue - control.min) / span) * 100;
        store.flashScrubHud(hudLabel, formatted, pct, defaultPct);
        return;
      }

      // R (or Backspace / 0) resets the active control
      if (e.key.toLowerCase() === 'r' || e.key === 'Backspace' || e.key === '0') {
        const control = resolveActiveControl(editState, focus);
        if (!control) return;
        e.preventDefault();
        if (Math.abs(control.value - control.defaultValue) > control.step * 0.5) {
          store.pushSnapshot();
          store.updateEditState((prev) => control.apply(prev, control.defaultValue));
          store.flashToast(`Reset ${control.label}`);
        }
        return;
      }

      // Enter applies highlighted editorial look / match / recipe, or cycles sub-controls
      if (e.key === 'Enter') {
        // Defer to native activation only when a control was explicitly keyboard-focused (e.g. Tab)
        if (isKeyboardFocusedControl(target)) return;
        // Prevent a stale mouse-clicked button from re-firing on spatial Enter
        if (target?.tagName === 'BUTTON' || target?.getAttribute('role') === 'button') {
          e.preventDefault();
        }

        if (focus.mode === 'adjust') {
          if (focus.adjustTool === 'temperature' || focus.adjustTool === 'tint') {
            e.preventDefault();
            store.setFocus({
              adjustTool: focus.adjustTool === 'temperature' ? 'tint' : 'temperature',
            });
            return;
          }
          if (focus.adjustTool === 'splitTone') {
            e.preventDefault();
            const idx = SPLIT_CYCLE_ORDER.findIndex(
              (o) => o.zone === focus.splitZone && o.axis === focus.splitAxis
            );
            const next = SPLIT_CYCLE_ORDER[(idx + 1) % SPLIT_CYCLE_ORDER.length];
            store.setFocus({ splitZone: next.zone, splitAxis: next.axis });
            return;
          }
          if (focus.adjustTool === 'hsl') {
            e.preventDefault();
            if (e.shiftKey) {
              const bIdx = HSL_BAND_ORDER.indexOf(focus.hslBand);
              store.setFocus({ hslBand: HSL_BAND_ORDER[(bIdx + 1) % HSL_BAND_ORDER.length] });
            } else {
              const aIdx = HSL_AXES.findIndex((a) => a.id === focus.hslAxis);
              store.setFocus({ hslAxis: HSL_AXES[(aIdx + 1) % HSL_AXES.length].id });
            }
            return;
          }
          if (focus.adjustTool === 'light') {
            e.preventDefault();
            if (!editState.lightShape.enabled) {
              store.pushSnapshot();
              store.updateEditState((p) => ({
                ...p,
                activeLook: p.activeLook === 'original' ? 'custom' : p.activeLook,
                lightShape: { ...p.lightShape, enabled: true },
              }));
              return;
            }
            const params: LightParam[] =
              editState.lightShape.type === 'linear'
                ? ['exposure', 'radius', 'angle']
                : ['exposure', 'radius'];
            const idx = params.indexOf(focus.lightParam);
            store.setFocus({ lightParam: params[(idx + 1) % params.length] });
            return;
          }
          if (focus.adjustTool === 'grain') {
            e.preventDefault();
            const idx = GRAIN_PARAMS.findIndex((g) => g.id === focus.grainParam);
            store.setFocus({ grainParam: GRAIN_PARAMS[(idx + 1) % GRAIN_PARAMS.length].id });
            return;
          }
          if (focus.adjustTool === 'halation') {
            e.preventDefault();
            store.setFocus({
              halationParam: focus.halationParam === 'halation' ? 'halationThreshold' : 'halation',
            });
            return;
          }
        }

        if (focus.mode === 'presets') {
          if (focus.presetControl === 'film') {
            const params = getAvailableFilmParams(editState);
            if (params.length > 1) {
              e.preventDefault();
              const idx = params.findIndex((p) => p.id === focus.filmParam);
              const next = params[(idx + 1) % params.length];
              store.setFocus({ presetControl: 'film', filmParam: next.id });
            }
            return;
          }

          const filmCount = FILM_STOCK_LIST.length;
          const matchIdx = filmCount + EDITORIAL_LOOK_IDS.length;
          if (presetCursor >= filmCount && presetCursor < matchIdx) {
            e.preventDefault();
            const lookId = EDITORIAL_LOOK_IDS[presetCursor - filmCount];
            if (lookId) store.selectSmartLook(lookId);
          } else if (presetCursor === matchIdx) {
            e.preventDefault();
            if (refStats) store.reapplyReference();
            else callbacksRef.current.triggerReferencePicker();
          } else if (presetCursor > matchIdx) {
            e.preventDefault();
            const recipe = recipes[presetCursor - matchIdx - 1];
            if (recipe) store.applyRecipe(recipe);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const store = useEditorStore.getState();
      if (e.code === 'Space') store.setShowOriginal(false);
      if (e.key === 'Alt') store.setHintsHeld(false);
    };

    const onBlur = () => {
      const store = useEditorStore.getState();
      store.setShowOriginal(false);
      store.setHintsHeld(false);
    };

    const onPaste = (e: ClipboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl?.tagName === 'INPUT' ||
        activeEl?.tagName === 'TEXTAREA' ||
        activeEl?.isContentEditable
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            void callbacksRef.current.openPhotoFile(file).then((ok) => {
              if (ok) useEditorStore.getState().flashToast('Pasted image from clipboard');
            });
          }
          break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('paste', onPaste);
    };
  }, [stageRef]);
}
