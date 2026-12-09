import { describe, expect, it } from 'vitest';
import { parseCubeLut } from './lutParser';

const IDENTITY_2X2X2_CUBE = `
# Identity 2^3 LUT
TITLE "Test Identity"
LUT_3D_SIZE 2
DOMAIN_MIN 0.0 0.0 0.0
DOMAIN_MAX 1.0 1.0 1.0
0 0 0
1 0 0
0 1 0
1 1 0
0 0 1
1 0 1
0 1 1
1 1 1
`;

describe('parseCubeLut', () => {
  it('parses a valid 3D .cube LUT with title and domain', () => {
    const lut = parseCubeLut(IDENTITY_2X2X2_CUBE, 'Fallback');
    expect(lut.name).toBe('Test Identity');
    expect(lut.size).toBe(2);
    expect(lut.domainMin).toEqual([0, 0, 0]);
    expect(lut.domainMax).toEqual([1, 1, 1]);
    expect(lut.data.length).toBe(2 * 2 * 2 * 3);
    expect(Array.from(lut.data.slice(0, 6))).toEqual([0, 0, 0, 1, 0, 0]);
    expect(Array.from(lut.data.slice(-3))).toEqual([1, 1, 1]);
  });

  it('rejects 1D .cube LUTs clearly', () => {
    expect(() => parseCubeLut('LUT_1D_SIZE 32\n0 0 0\n')).toThrow(/1D .cube LUTs/i);
  });

  it('rejects malformed or incomplete 3D LUTs', () => {
    expect(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0\n1 1 1\n')).toThrow();
  });
});
