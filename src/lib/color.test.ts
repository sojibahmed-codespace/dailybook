import { describe, expect, it } from 'vitest';
import { argbToHex, withAlpha } from './color';

describe('argbToHex', () => {
  it('converts the colours from the CoinPie backup', () => {
    expect(argbToHex(4294924831)).toBe('#FF5A1F'); // Food orange
    expect(argbToHex(4281303277)).toBe('#2F80ED'); // Transport blue
    expect(argbToHex(4279505424)).toBe('#141210'); // Rent black
  });
  it('adds alpha', () => {
    expect(withAlpha('#FF5A1F', 0.15)).toBe('#FF5A1F26');
    expect(withAlpha('#FF5A1F', 1)).toBe('#FF5A1FFF');
  });
});
