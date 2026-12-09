import { cloneEditState, createDefaultEditState, type EditState } from '../types/editor';

export const MAX_HISTORY = 30;

export interface HistoryState {
  present: EditState;
  past: EditState[];
  future: EditState[];
}

export function createInitialHistory(initial?: EditState): HistoryState {
  return {
    present: initial ?? createDefaultEditState(),
    past: [],
    future: [],
  };
}

export function commitHistory(state: HistoryState, next: EditState): HistoryState {
  return {
    present: next,
    past: [...state.past.slice(-(MAX_HISTORY - 1)), cloneEditState(state.present)],
    future: [],
  };
}

export function commitHistoryUpdater(
  state: HistoryState,
  updater: (prev: EditState) => EditState
): HistoryState {
  return commitHistory(state, updater(state.present));
}

export function snapshotHistory(state: HistoryState): HistoryState {
  return {
    present: state.present,
    past: [...state.past.slice(-(MAX_HISTORY - 1)), cloneEditState(state.present)],
    future: [],
  };
}

export function updateHistoryPresent(
  state: HistoryState,
  updater: (prev: EditState) => EditState
): HistoryState {
  return {
    ...state,
    present: updater(state.present),
  };
}

export function undoHistory(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    present: previous,
    past: state.past.slice(0, -1),
    future: [...state.future.slice(-(MAX_HISTORY - 1)), cloneEditState(state.present)],
  };
}

export function redoHistory(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[state.future.length - 1];
  return {
    present: next,
    past: [...state.past.slice(-(MAX_HISTORY - 1)), cloneEditState(state.present)],
    future: state.future.slice(0, -1),
  };
}

export function resetHistoryState(
  state: HistoryState,
  next: EditState | ((prev: EditState) => EditState)
): HistoryState {
  const resolved = typeof next === 'function' ? next(state.present) : next;
  return {
    present: resolved,
    past: [],
    future: [],
  };
}
