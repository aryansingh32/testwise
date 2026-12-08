import { PrivateStorageService } from './storage.service';

describe('private evidence signatures', () => {
  const storage = new PrivateStorageService();
  it('accepts a valid unexpired signature and rejects modified keys', () => {
    const url = new URL(storage.signedUrl('evidence/example.jpg'), 'http://localhost');
    const exp = url.searchParams.get('exp')!;
    const sig = url.searchParams.get('sig')!;
    expect(storage.verify('evidence/example.jpg', exp, sig)).toBe(true);
    expect(storage.verify('evidence/other.jpg', exp, sig)).toBe(false);
  });
  it.each(['NaN', 'Infinity', '-1', '1e30', ''])('rejects invalid expiry %s', exp => {
    expect(storage.verify('evidence/example.jpg', exp, 'a'.repeat(64))).toBe(false);
  });
  it('rejects non-ASCII signatures without throwing a timingSafeEqual length error', () => {
    expect(storage.verify('evidence/example.jpg', String(Math.floor(Date.now() / 1000) + 900), 'é'.repeat(64))).toBe(false);
  });
});
