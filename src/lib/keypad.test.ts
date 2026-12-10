import { describe, expect, it } from 'vitest';
import { applyKey, type KeypadKey } from './keypad';

const type = (keys: KeypadKey[], decimals = 2) => keys.reduce((e, k) => applyKey(e, k, decimals), '');

describe('applyKey', () => {
  it('types numbers', () => {
    expect(type(['1', '2', '0'])).toBe('120');
  });
  it('replaces a leading zero', () => {
    expect(type(['0', '5'])).toBe('5');
    expect(type(['0', '0'])).toBe('0');
  });
  it('limits decimals to the currency', () => {
    expect(type(['1', '.', '2', '5', '9'])).toBe('1.25');
    expect(type(['1', '.', '5'], 0)).toBe('15');
    expect(type(['.', '5'])).toBe('0.5');
    expect(type(['1', '.', '.', '2'])).toBe('1.2');
  });
  it('handles operators', () => {
    expect(type(['+'])).toBe('');
    expect(type(['1', '2', '0', '+', '4', '0'])).toBe('120+40');
    expect(type(['1', '+', '-'])).toBe('1-');
    expect(type(['1', '.', '+'])).toBe('1+');
    expect(type(['1', '+', '.', '5'])).toBe('1+0.5');
    expect(type(['1', '.', '5', '+', '2', '.', '2', '5'])).toBe('1.5+2.25');
  });
  it('deletes and clears', () => {
    expect(type(['1', '2', 'back'])).toBe('1');
    expect(type(['back'])).toBe('');
    expect(type(['1', '+', '2', 'clear'])).toBe('');
  });
  it('caps length', () => {
    const many = Array<KeypadKey>(30).fill('9');
    expect(type(many)).toBe('9999999999');
  });
});
