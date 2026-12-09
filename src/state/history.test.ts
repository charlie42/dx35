import { describe, expect, it } from 'vitest';
import { createDefaultEditState } from '../types/editor';
import {
  commitHistory,
  createInitialHistory,
  MAX_HISTORY,
  redoHistory,
  resetHistoryState,
  snapshotHistory,
  undoHistory,
  updateHistoryPresent,
} from './history';

describe('Undo/redo history helpers', () => {
  it('commits, undoes, and redoes edit states cleanly', () => {
    let h = createInitialHistory();
    const s1 = { ...createDefaultEditState(), exposure: 0.5 };
    const s2 = { ...createDefaultEditState(), exposure: 1.0 };

    h = commitHistory(h, s1);
    h = commitHistory(h, s2);
    expect(h.present.exposure).toBe(1.0);
    expect(h.past).toHaveLength(2);
    expect(h.future).toHaveLength(0);

    h = undoHistory(h);
    expect(h.present.exposure).toBe(0.5);
    expect(h.future).toHaveLength(1);

    h = undoHistory(h);
    expect(h.present.exposure).toBe(0);

    // Extra undo is a no-op
    expect(undoHistory(h)).toBe(h);

    h = redoHistory(h);
    expect(h.present.exposure).toBe(0.5);

    // New commit clears future stack
    h = commitHistory(h, { ...createDefaultEditState(), contrast: 0.3 });
    expect(h.future).toHaveLength(0);
    expect(h.present.contrast).toBe(0.3);
  });

  it('caps history length at MAX_HISTORY', () => {
    let h = createInitialHistory();
    for (let i = 1; i <= MAX_HISTORY + 10; i++) {
      h = commitHistory(h, { ...createDefaultEditState(), exposure: i * 0.01 });
    }
    expect(h.past).toHaveLength(MAX_HISTORY);
  });

  it('supports snapshot + live scrubber updates + resetHistoryState', () => {
    let h = createInitialHistory();
    h = snapshotHistory(h);
    h = updateHistoryPresent(h, (prev) => ({ ...prev, exposure: 0.4 }));
    h = updateHistoryPresent(h, (prev) => ({ ...prev, exposure: 0.8 }));
    expect(h.past).toHaveLength(1);
    expect(h.present.exposure).toBe(0.8);

    h = undoHistory(h);
    expect(h.present.exposure).toBe(0);

    h = resetHistoryState(h, { ...createDefaultEditState(), grain: 0.25 });
    expect(h.past).toHaveLength(0);
    expect(h.future).toHaveLength(0);
    expect(h.present.grain).toBe(0.25);
  });
});
