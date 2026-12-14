import { createHash, createHmac } from 'crypto';

export interface S3StorageConfig {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  publicBucket: string;
  privateBucket: string;
  publicUrl: string;
  forcePathStyle: boolean;
}

export function readS3StorageConfig(env: NodeJS.ProcessEnv = process.env): S3StorageConfig | null {
  const endpoint = (env.S3_ENDPOINT || env.AWS_ENDPOINT_URL_S3 || env.TIGRIS_STORAGE_ENDPOINT || '').trim().replace(/\/+$/, '');
  const accessKeyId = (env.S3_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID || env.TIGRIS_STORAGE_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (env.S3_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY || env.TIGRIS_STORAGE_SECRET_ACCESS_KEY || '').trim();
  const isTigris = endpoint.includes('storage.dev') || endpoint.includes('tigris.dev');
  const region = (env.S3_REGION || env.AWS_REGION || env.TIGRIS_STORAGE_REGION || (isTigris ? 'auto' : 'us-east-1')).trim();
  const defaultBucket = (env.S3_BUCKET || env.TIGRIS_STORAGE_BUCKET || env.AWS_S3_BUCKET_NAME || '').trim();
  const publicBucket = (env.S3_PUBLIC_BUCKET || defaultBucket).trim();
  const privateBucket = (env.S3_PRIVATE_BUCKET || defaultBucket).trim();
  const publicUrl = (env.S3_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const forcePathStyle =
    env.S3_FORCE_PATH_STYLE === 'true'
      ? true
      : env.S3_FORCE_PATH_STYLE === 'false'
        ? false
        : !isTigris;
  if (!endpoint || !accessKeyId || !secretAccessKey || (!publicBucket && !privateBucket)) return null;
  return { endpoint, accessKeyId, secretAccessKey, region, publicBucket, privateBucket, publicUrl, forcePathStyle };
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodePath(pathname: string): string {
  return pathname
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/');
}

export function buildS3ObjectUrl(cfg: Pick<S3StorageConfig, 'endpoint' | 'forcePathStyle'>, bucket: string, key: string): URL {
  const cleanKey = key.replace(/^\/+/, '');
  const base = new URL(cfg.endpoint);
  const basePath = base.pathname.replace(/\/+$/, '');
  if (cfg.forcePathStyle) {
    base.pathname = `${basePath}/${bucket}/${cleanKey}`;
  } else {
    base.hostname = `${bucket}.${base.hostname}`;
    base.pathname = `${basePath}/${cleanKey}`;
  }
  return base;
}

export function signS3Request(params: {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  extraHeaders?: Record<string, string>;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const headers: Record<string, string> = {
    host: params.url.host,
    'x-amz-content-sha256': params.payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(params.extraHeaders ?? {})) {
    headers[k.toLowerCase()] = v.trim();
  }

  const sortedKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const queryEntries = [...params.url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryEntries.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join('&');
  const canonicalUri = encodePath(params.url.pathname || '/');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export class S3ObjectStore {
  constructor(readonly config: S3StorageConfig) {}

  async putObject(bucket: string, key: string, body: Buffer, contentType: string, cacheControl?: string): Promise<void> {
    const url = buildS3ObjectUrl(this.config, bucket, key);
    const extraHeaders: Record<string, string> = {
      'content-type': contentType,
      ...(cacheControl ? { 'cache-control': cacheControl } : {}),
    };
    const headers = signS3Request({
      method: 'PUT',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      payloadHash: sha256Hex(body),
      extraHeaders,
    });
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      throw new Error(`S3 PUT ${key} failed (${res.status}): ${msg.slice(0, 200)}`);
    }
  }

  async getObject(bucket: string, key: string): Promise<Buffer | null> {
    const url = buildS3ObjectUrl(this.config, bucket, key);
    const headers = signS3Request({
      method: 'GET',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      payloadHash: sha256Hex(''),
    });
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`S3 GET ${key} failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  async headObject(bucket: string, key: string): Promise<boolean> {
    const url = buildS3ObjectUrl(this.config, bucket, key);
    const headers = signS3Request({
      method: 'HEAD',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      payloadHash: sha256Hex(''),
    });
    const res = await fetch(url, {
      method: 'HEAD',
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  }

  async deleteObject(bucket: string, key: string): Promise<void> {
    const url = buildS3ObjectUrl(this.config, bucket, key);
    const headers = signS3Request({
      method: 'DELETE',
      url,
      region: this.config.region,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      payloadHash: sha256Hex(''),
    });
    const res = await fetch(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (res && !res.ok && res.status !== 404) {
      throw new Error(`S3 DELETE ${key} failed (${res.status})`);
    }
  }
}
