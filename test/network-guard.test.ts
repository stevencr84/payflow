import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { NetworkAccessBlockedError } from './setup/block-network.js';

describe('offline test guard', () => {
  it('rejects outbound fetch calls', async () => {
    await expect(fetch('https://example.com')).rejects.toBeInstanceOf(NetworkAccessBlockedError);
  });

  it('rejects raw socket connections', () => {
    expect(() => net.connect({ host: 'example.com', port: 443 })).toThrow(NetworkAccessBlockedError);
  });
});
