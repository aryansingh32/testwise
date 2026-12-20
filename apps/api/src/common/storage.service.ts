import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { extname, join } from 'path';
import { readS3StorageConfig, S3ObjectStore } from './s3-storage';

const ALLOWED = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const ALLOWED_VIDEOS = new Set(['.mp4', '.webm', '.mov']);
const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};
export const UPLOAD_DIR = join(process.cwd(), 'uploads');

function hasValidImageMagic(ext: string, data: Buffer): boolean {
  if (data.length < 12) return false;
  if (ext === '.png') {
    return data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  }
  if (ext === '.gif') {
    const hdr = data.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (ext === '.webp') {
    return data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function hasValidVideoMagic(ext: string, data: Buffer): boolean {
  if (data.length < 12) return false;
  if (ext === '.mp4' || ext === '.mov') {
    return data.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (ext === '.webm') {
    return data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3;
  }
  return false;
}

function createStoreFromEnv(): S3ObjectStore | null {
  const cfg = readS3StorageConfig();
  return cfg ? new S3ObjectStore(cfg) : null;
}

/**
 * Persistent S3-compatible object storage (Neon Object Storage / Cloudflare R2 / AWS S3)
 * with automatic local-disk fallback for development and unit tests.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3: S3ObjectStore | null;

  constructor() {
    this.s3 = createStoreFromEnv();
    if (!this.s3 && process.env.NODE_ENV === 'production') {
      this.logger.warn('External object storage (S3_*/AWS_*) is not configured; public uploads use local ephemeral disk');
    }
  }

  isExternalEnabled(): boolean {
    return !!(this.s3 && this.s3.config.publicBucket);
  }

  private publicUrlFor(relKey: string): string {
    const cleanKey = relKey.replace(/^\/+/, '');
    if (this.s3?.config.publicUrl) {
      return `${this.s3.config.publicUrl}/${cleanKey}`;
    }
    const base = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/+$/, '');
    return `${base}/uploads/${cleanKey}`;
  }

  async savePublicAsset(relKey: string, contentType: string, data: Buffer, cacheControl = 'public, max-age=604800, immutable'): Promise<string> {
    const cleanKey = relKey.replace(/^\/+/, '');
    if (!/^[a-z0-9/_-]+\.[a-z0-9]+$/i.test(cleanKey) || cleanKey.includes('..')) {
      throw new BadRequestException('Invalid upload key');
    }
    if (this.s3 && this.s3.config.publicBucket) {
      await this.s3.putObject(this.s3.config.publicBucket, `uploads/${cleanKey}`, data, contentType, cacheControl);
      return this.publicUrlFor(cleanKey);
    }
    const target = join(UPLOAD_DIR, cleanKey);
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, data);
    return this.publicUrlFor(cleanKey);
  }

  async hasPublicAsset(relKey: string): Promise<boolean> {
    const cleanKey = relKey.replace(/^\/+/, '');
    if (this.s3 && this.s3.config.publicBucket) {
      return this.s3.headObject(this.s3.config.publicBucket, `uploads/${cleanKey}`).catch(() => false);
    }
    return false;
  }

  async readPublic(relKey: string): Promise<{ data: Buffer; mime: string } | null> {
    const cleanKey = relKey.replace(/^\/+/, '');
    if (!/^[a-z0-9/_-]+\.[a-z0-9]+$/i.test(cleanKey) || cleanKey.includes('..')) return null;
    const mime = MIME_BY_EXT[extname(cleanKey).toLowerCase()] ?? 'application/octet-stream';
    if (this.s3 && this.s3.config.publicBucket) {
      const data = await this.s3.getObject(this.s3.config.publicBucket, `uploads/${cleanKey}`).catch(() => null);
      if (data) return { data, mime };
    }
    const local = await readFile(join(UPLOAD_DIR, cleanKey)).catch(() => null);
    return local ? { data: local, mime } : null;
  }

  async saveImage(originalName: string, data: Buffer, folder = 'images'): Promise<string> {
    const ext = extname(originalName).toLowerCase();
    if (!ALLOWED.has(ext)) throw new BadRequestException(`Unsupported image type: ${ext || 'none'}`);
    if (!hasValidImageMagic(ext, data)) throw new BadRequestException('Invalid image file contents');
    if (data.length > 5 * 1024 * 1024) throw new BadRequestException(`${originalName} is larger than 5 MB`);
    if (!/^[a-z0-9/_-]+$/i.test(folder) || folder.includes('..')) throw new BadRequestException('Invalid upload folder');
    const relKey = `${folder}/${randomUUID()}${ext}`;
    return this.savePublicAsset(relKey, MIME_BY_EXT[ext] ?? 'application/octet-stream', data);
  }

  async saveVideo(originalName: string, data: Buffer, folder = 'videos'): Promise<string> {
    const ext = extname(originalName).toLowerCase();
    if (!ALLOWED_VIDEOS.has(ext)) throw new BadRequestException(`Unsupported video type: ${ext || 'none'}`);
    if (!hasValidVideoMagic(ext, data)) throw new BadRequestException('Invalid video file contents');
    if (data.length > 50 * 1024 * 1024) throw new BadRequestException(`${originalName} is larger than 50 MB`);
    if (!/^[a-z0-9/_-]+$/i.test(folder) || folder.includes('..')) throw new BadRequestException('Invalid upload folder');
    const relKey = `${folder}/${randomUUID()}${ext}`;
    return this.savePublicAsset(relKey, MIME_BY_EXT[ext] ?? 'application/octet-stream', data);
  }
}

/** Private files (proctoring evidence, admin exports). Never served statically; read through signed admin URLs or authorized controllers. */
export const PRIVATE_DIR = join(process.cwd(), 'private-uploads');

const PRIVATE_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'audio/mp4': '.m4a',
  'audio/m4a': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/webm': '.webm',
  'audio/3gpp': '.3gp',
  'text/csv': '.csv',
  'application/json': '.json',
};

function evidenceSecret() {
  return `evidence:${process.env.JWT_ADMIN_SECRET ?? 'dev'}`;
}

@Injectable()
export class PrivateStorageService {
  private readonly logger = new Logger(PrivateStorageService.name);
  private readonly s3: S3ObjectStore | null;

  constructor() {
    this.s3 = createStoreFromEnv();
    if (!this.s3 && process.env.NODE_ENV === 'production') {
      this.logger.warn('External object storage (S3_*/AWS_*) is not configured; private evidence & exports use local ephemeral disk');
    }
  }

  isExternalEnabled(): boolean {
    return !!(this.s3 && this.s3.config.privateBucket);
  }

  async save(folder: string, mime: string, data: Buffer): Promise<{ key: string; mime: string }> {
    const normalized = mime.toLowerCase();
    const ext = PRIVATE_TYPES[normalized];
    if (!ext) throw new BadRequestException(`Unsupported evidence type: ${mime}`);
    if (ext === '.png' || ext === '.jpg' || ext === '.webp') {
      if (!hasValidImageMagic(ext, data)) throw new BadRequestException('Invalid image evidence contents');
    } else if (normalized === 'audio/webm' && (data.length < 4 || data[0] !== 0x1a || data[1] !== 0x45 || data[2] !== 0xdf || data[3] !== 0xa3)) {
      throw new BadRequestException('Invalid audio/webm evidence contents');
    } else if ((normalized === 'audio/wav' || normalized === 'audio/x-wav') && (data.length < 12 || data.subarray(0, 4).toString('ascii') !== 'RIFF' || data.subarray(8, 12).toString('ascii') !== 'WAVE')) {
      throw new BadRequestException('Invalid WAV evidence contents');
    } else if ((normalized === 'audio/mp4' || normalized === 'audio/m4a' || normalized === 'audio/x-m4a' || normalized === 'audio/3gpp') && (data.length < 8 || data.subarray(4, 8).toString('ascii') !== 'ftyp')) {
      throw new BadRequestException('Invalid audio container evidence contents');
    } else if (normalized === 'audio/mpeg' && (data.length < 3 || !(data.subarray(0, 3).toString('ascii') === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)))) {
      throw new BadRequestException('Invalid MP3 evidence contents');
    } else if (normalized === 'audio/aac' && (data.length < 2 || !(data[0] === 0xff && (data[1] & 0xf0) === 0xf0))) {
      throw new BadRequestException('Invalid AAC evidence contents');
    } else if (normalized === 'application/json') {
      try { JSON.parse(data.toString('utf8')); } catch { throw new BadRequestException('Invalid JSON payload'); }
    }
    const max = Number(process.env.EVIDENCE_MAX_MB ?? 8) * 1024 * 1024;
    if (data.length > max) throw new BadRequestException('Evidence file too large');
    if (!/^[a-z0-9/_-]+$/i.test(folder) || folder.includes('..')) throw new BadRequestException('Bad folder');
    const key = `${folder}/${randomUUID()}${ext}`;
    await this.saveRaw(key, normalized, data);
    return { key, mime: normalized };
  }

  async saveRaw(key: string, mime: string, data: Buffer): Promise<void> {
    this.validateKey(key);
    if (this.s3 && this.s3.config.privateBucket) {
      await this.s3.putObject(this.s3.config.privateBucket, key, data, mime, 'private, max-age=600');
      return;
    }
    const target = this.path(key);
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, data);
  }

  private validateKey(key: string) {
    if (!/^[a-z0-9/_-]+\.[a-z0-9]+$/i.test(key) || key.includes('..')) throw new BadRequestException('Bad key');
  }

  private path(key: string) {
    this.validateKey(key);
    return join(PRIVATE_DIR, key);
  }

  async read(key: string): Promise<Buffer> {
    this.validateKey(key);
    if (this.s3 && this.s3.config.privateBucket) {
      const obj = await this.s3.getObject(this.s3.config.privateBucket, key);
      if (obj) return obj;
    }
    return readFile(this.path(key));
  }

  async remove(key: string) {
    this.validateKey(key);
    if (this.s3 && this.s3.config.privateBucket) {
      await this.s3.deleteObject(this.s3.config.privateBucket, key).catch(() => undefined);
    }
    await unlink(this.path(key)).catch(() => undefined);
  }

  /** Short-lived URL an admin <img>/<audio> can load without an Authorization header. */
  signedUrl(key: string, ttlSeconds = 900) {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = createHmac('sha256', evidenceSecret()).update(`${key}:${exp}`).digest('hex');
    return `${process.env.PUBLIC_BASE_URL ?? ''}/v1/proctor/evidence?key=${encodeURIComponent(key)}&exp=${exp}&sig=${sig}`;
  }

  verify(key: string, exp: string, sig: string) {
    if (!key || !/^[0-9]+$/.test(exp) || !Number.isSafeInteger(Number(exp)) || Number(exp) <= Date.now() / 1000 || !/^[a-f0-9]{64}$/.test(sig)) return false;
    const want = createHmac('sha256', evidenceSecret()).update(`${key}:${exp}`).digest('hex');
    return want.length === sig.length && timingSafeEqual(Buffer.from(want), Buffer.from(sig));
  }

  mimeOf(key: string) {
    const ext = extname(key).toLowerCase();
    return Object.entries(PRIVATE_TYPES).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream';
  }
}
