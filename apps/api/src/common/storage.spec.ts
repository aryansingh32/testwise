import { buildS3ObjectUrl, readS3StorageConfig, signS3Request } from './s3-storage';
import { PrivateStorageService, StorageService } from './storage.service';

describe('private evidence signatures & S3-compatible external storage', () => {
  const prevEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...prevEnv };
    jest.restoreAllMocks();
  });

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

  it('parses S3/Neon Object Storage credentials and generates path-style SigV4 headers', () => {
    const cfg = readS3StorageConfig({
      AWS_ENDPOINT_URL_S3: 'https://s3.ap-southeast-1.neon.tech/',
      AWS_ACCESS_KEY_ID: 'AKIA_TEST_KEY',
      AWS_SECRET_ACCESS_KEY: 'secret-test-key',
      AWS_REGION: 'ap-southeast-1',
      S3_BUCKET: 'testwise-media',
    });
    expect(cfg).toMatchObject({
      endpoint: 'https://s3.ap-southeast-1.neon.tech',
      region: 'ap-southeast-1',
      publicBucket: 'testwise-media',
      privateBucket: 'testwise-media',
      forcePathStyle: true,
    });
    const url = buildS3ObjectUrl(cfg!, cfg!.privateBucket, 'proctor/s1/file.jpg');
    expect(url.toString()).toBe('https://s3.ap-southeast-1.neon.tech/testwise-media/proctor/s1/file.jpg');

    const headers = signS3Request({
      method: 'PUT',
      url,
      region: cfg!.region,
      accessKeyId: cfg!.accessKeyId,
      secretAccessKey: cfg!.secretAccessKey,
      payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      extraHeaders: { 'content-type': 'image/jpeg' },
      now: new Date('2026-12-14T00:00:00.000Z'),
    });
    expect(headers['x-amz-date']).toBe('20261214T000000Z');
    expect(headers.authorization).toContain('AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY/20261214/ap-southeast-1/s3/aws4_request');
    expect(headers.authorization).toContain('SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date');
  });

  it('parses TIGRIS_STORAGE_* env vars with auto region and virtual-hosted URL routing', () => {
    const cfg = readS3StorageConfig({
      TIGRIS_STORAGE_ENDPOINT: 'https://t3.storage.dev/',
      TIGRIS_STORAGE_ACCESS_KEY_ID: 'tid_example',
      TIGRIS_STORAGE_SECRET_ACCESS_KEY: 'tsec_example',
      TIGRIS_STORAGE_BUCKET: 'testwise',
    });
    expect(cfg).toMatchObject({
      endpoint: 'https://t3.storage.dev',
      region: 'auto',
      publicBucket: 'testwise',
      privateBucket: 'testwise',
      forcePathStyle: false,
    });
    const url = buildS3ObjectUrl(cfg!, cfg!.publicBucket, 'uploads/images/sample.png');
    expect(url.toString()).toBe('https://testwise.t3.storage.dev/uploads/images/sample.png');
  });

  it('stores and reads public uploads and private evidence via S3 when configured', async () => {
    process.env.S3_ENDPOINT = 'https://storage.example.com';
    process.env.S3_ACCESS_KEY_ID = 'key-1';
    process.env.S3_SECRET_ACCESS_KEY = 'secret-1';
    process.env.S3_BUCKET = 'tw-bucket';
    process.env.PUBLIC_BASE_URL = 'https://api.example.com';

    const objects = new Map<string, Buffer>();
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      if (method === 'PUT') {
        objects.set(url, Buffer.from(init?.body as Uint8Array));
        return new Response(null, { status: 200 });
      }
      if (method === 'GET') {
        const hit = objects.get(url);
        return hit ? new Response(new Uint8Array(hit), { status: 200 }) : new Response(null, { status: 404 });
      }
      if (method === 'DELETE') {
        objects.delete(url);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    });

    const pub = new StorageService();
    const priv = new PrivateStorageService();
    expect(pub.isExternalEnabled()).toBe(true);
    expect(priv.isExternalEnabled()).toBe(true);

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const savedUrl = await pub.saveImage('sample.png', pngHeader, 'questions');
    expect(savedUrl).toMatch(/^https:\/\/api\.example\.com\/uploads\/questions\/[0-9a-f-]+\.png$/);
    const relKey = savedUrl.replace('https://api.example.com/uploads/', '');
    const fetchedPub = await pub.readPublic(relKey);
    expect(fetchedPub?.data.equals(pngHeader)).toBe(true);

    const ev = await priv.save('proctor/sess1', 'image/png', pngHeader);
    expect((await priv.read(ev.key)).equals(pngHeader)).toBe(true);
    await priv.remove(ev.key);
    await expect(priv.read(ev.key)).rejects.toThrow();
  });
});
