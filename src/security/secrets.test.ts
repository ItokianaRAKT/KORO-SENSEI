import { describe, expect, it } from 'vitest';
import { SecretBox } from './secrets.js';

const k1 = Buffer.alloc(32, 1).toString('base64');
const k2 = Buffer.alloc(32, 2).toString('base64');

describe('SecretBox', () => {
  it('round-trips, never stores plain text, detects tampering and wrong keys', () => {
    const box = new SecretBox(k1);
    const sealed = box.seal('refresh-token-123');
    expect(sealed).not.toContain('refresh-token-123');
    expect(box.seal('refresh-token-123')).not.toBe(sealed); // random IV
    expect(box.open(sealed)).toBe('refresh-token-123');
    const parts = sealed.split('.');
    parts[4] = Buffer.from('forged').toString('base64url');
    expect(() => box.open(parts.join('.'))).toThrow();
    expect(() => new SecretBox(k2).open(sealed)).toThrow(/ENCRYPTION_KEY/);
    expect(() => new SecretBox('short')).toThrow(/32 bytes/);
  });

  it('rotates: the previous key still opens old secrets, which are reported stale', () => {
    const old = new SecretBox(k1).seal('x');
    const rotated = new SecretBox(k2, k1);
    expect(rotated.open(old)).toBe('x');
    expect(rotated.isStale(old)).toBe(true);
    expect(rotated.isStale(rotated.seal('x'))).toBe(false);
  });
});
