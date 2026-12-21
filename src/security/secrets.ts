import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Encrypts secrets at rest (AES-256-GCM). Keys: 32 bytes, base64, from the environment, never from the database.
 * A previous key can still decrypt, so the key can be rotated: new writes always use the current key.
 * Format: v1.<key id>.<iv>.<tag>.<ciphertext> (base64url).
 */
export class SecretBox {
  private readonly keys: { id: string; key: Buffer }[];

  constructor(current: string, previous?: string) {
    this.keys = [current, previous].filter((k): k is string => !!k).map((k) => {
      const key = Buffer.from(k, 'base64');
      if (key.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes encoded in base64 (openssl rand -base64 32)');
      return { id: createHash('sha256').update(key).digest('hex').slice(0, 8), key };
    });
  }

  seal(plain: string): string {
    const { id, key } = this.keys[0]!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', id, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
  }

  open(sealed: string): string {
    const [v, id, iv, tag, data] = sealed.split('.');
    const key = this.keys.find((k) => k.id === id)?.key;
    if (v !== 'v1' || !key || !iv || !tag || data === undefined) throw new Error('Secret unreadable: unknown format or key (ENCRYPTION_KEY changed?)');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }

  /** True when the secret was sealed with an older key and should be re-sealed. */
  isStale(sealed: string): boolean {
    return sealed.split('.')[1] !== this.keys[0]!.id;
  }
}
