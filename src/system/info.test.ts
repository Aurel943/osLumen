import { describe, expect, it } from 'vitest';
import { bytes, duration, osName } from './info';

describe('infos système', () => {
  it('formate les tailles', () => {
    expect(bytes(null)).toBe('—');
    expect(bytes(512)).toBe('512 o');
    expect(bytes(1536)).toBe('1,5 Ko');
    expect(bytes(8 * 2 ** 30)).toBe('8 Go');
    expect(bytes(250 * 2 ** 30)).toBe('250 Go');
  });
  it('formate les durées', () => {
    expect(duration(42)).toBe('42 s');
    expect(duration(125)).toBe('2 min');
    expect(duration(3 * 3600 + 120)).toBe('3 h 2 min');
    expect(duration(2 * 86400 + 5 * 3600)).toBe('2 j 5 h');
  });
  it('reconnaît le système', () => {
    expect(osName('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows');
    expect(osName('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macOS');
    expect(osName('Mozilla/5.0 (X11; Linux x86_64)')).toBe('Linux');
    expect(osName('Mozilla/5.0 (Linux; Android 14)')).toBe('Android');
    expect(osName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('iOS');
  });
});
