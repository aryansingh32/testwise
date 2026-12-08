import { BadRequestException, Injectable } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { extname, join } from 'path';

const ALLOWED = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const ALLOWED_VIDEOS = new Set(['.mp4', '.webm', '.mov']);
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

/**
 * Local-disk storage for development. Swap for an S3-compatible bucket
 * (Railway Buckets / R2) in production behind the same interface.
 */
@Injectable()
export class StorageService {
  async saveImage(originalName: string, data: Buffer, folder = 'images'): Promise<string> {
    const ext = extname(originalName).toLowerCase();
    if (!ALLOWED.has(ext)) throw new BadRequestException(`Unsupported image type: ${ext || 'none'}`);
    if (!hasValidImageMagic(ext, data)) throw new BadRequestException('Invalid image file contents');
    if (data.length > 5 * 1024 * 1024) throw new BadRequestException(`${originalName} is larger than 5 MB`);
    if (!/^[a-z0-9/_-]+$/i.test(folder) || folder.includes('..')) throw new BadRequestException('Invalid upload folder');
    const dir = join(UPLOAD_DIR, folder);
    await mkdir(dir, { recursive: true });
    const name = `${randomUUID()}${ext}`;
    await writeFile(join(dir, name), data);
    return `${process.env.PUBLIC_BASE_URL ?? ''}/uploads/${folder}/${name}`;
  }

  async saveVideo(originalName: string, data: Buffer, folder = 'videos'): Promise<string> {
    const ext = extname(originalName).toLowerCase();
    if (!ALLOWED_VIDEOS.has(ext)) throw new BadRequestException(`Unsupported video type: ${ext || 'none'}`);
    if (!hasValidVideoMagic(ext, data)) throw new BadRequestException('Invalid video file contents');
    if (data.length > 50 * 1024 * 1024) throw new BadRequestException(`${originalName} is larger than 50 MB`);
    if (!/^[a-z0-9/_-]+$/i.test(folder) || folder.includes('..')) throw new BadRequestException('Invalid upload folder');
    const dir = join(UPLOAD_DIR, folder);
    await mkdir(dir, { recursive: true });
    const name = `${randomUUID()}${ext}`;
    await writeFile(join(dir, name), data);
    return `${process.env.PUBLIC_BASE_URL ?? ''}/uploads/${folder}/${name}`;
  }
}

/** Private files (proctoring evidence). Never served statically; read through signed admin URLs. */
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
};

function evidenceSecret() {
  return `evidence:${process.env.JWT_ADMIN_SECRET ?? 'dev'}`;
}

@Injectable()
export class PrivateStorageService {
  async save(folder: string, mime: string, data: Buffer): Promise<{ key: string; mime: string }> {
    const ext = PRIVATE_TYPES[mime.toLowerCase()];
    if (!ext) throw new BadRequestException(`Unsupported evidence type: ${mime}`);
    const max = Number(process.env.EVIDENCE_MAX_MB ?? 8) * 1024 * 1024;
    if (data.length > max) throw new BadRequestException('Evidence file too large');
    if (!/^[a-z0-9/_-]+$/i.test(folder)) throw new BadRequestException('Bad folder');
    const dir = join(PRIVATE_DIR, folder);
    await mkdir(dir, { recursive: true });
    const key = `${folder}/${randomUUID()}${ext}`;
    await writeFile(join(PRIVATE_DIR, key), data);
    return { key, mime: mime.toLowerCase() };
  }

  private path(key: string) {
    if (!/^[a-z0-9/_-]+\.[a-z0-9]+$/i.test(key) || key.includes('..')) throw new BadRequestException('Bad key');
    return join(PRIVATE_DIR, key);
  }

  read(key: string) {
    return readFile(this.path(key));
  }

  async remove(key: string) {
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
