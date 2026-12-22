import { describe, expect, it } from 'vitest';
import { isValidQrPayload, renderQr } from './qr';

describe('room QR codes', () => {
  it('accepts only the cpm:v1 payload the mobile scanner reads (D-20)', () => {
    expect(isValidQrPayload('cpm:v1:tok_0123456789abcdefghij')).toBe(true);
    expect(isValidQrPayload('cpm:v1:')).toBe(false);
    expect(isValidQrPayload('https://example.com')).toBe(false);
  });

  it('renders a PNG data URL', async () => {
    await expect(renderQr('cpm:v1:tok_0123456789abcdefghij', 200)).resolves.toMatch(/^data:image\/png;base64,/);
  });

  it('refuses a foreign payload', async () => {
    await expect(renderQr('hello')).rejects.toThrow('Not a room QR payload');
  });
});
