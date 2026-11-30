import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { TokenCredential } from '@azure/identity';
import {
  BlobSASPermissions,
  BlobServiceClient,
  type ContainerClient,
  generateBlobSASQueryParameters,
} from '@azure/storage-blob';
import type { StoragePort } from '@vetos/jobs';
import { hmacSign, hmacVerify } from '@vetos/utils/server';

type Area = 'quarantine' | 'clean';
const UPLOAD_TTL_MS = 10 * 60_000;
const DOWNLOAD_TTL_MS = 5 * 60_000;

const contentDisposition = (fileName: string) =>
  `attachment; filename="${fileName.replace(/[^\w. -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;

/** Filesystem storage for development, with the same signed-URL contract as Azure. */
export class LocalStorageAdapter implements StoragePort {
  constructor(
    private readonly root: string,
    private readonly baseUrl: string,
    private readonly secret: string,
    private readonly now: () => number = Date.now,
  ) {}

  private file(area: Area, key: string): string {
    const base = path.resolve(this.root, area);
    const full = path.resolve(base, key);
    if (!full.startsWith(`${base}${path.sep}`)) throw new Error('Invalid storage key');
    return full;
  }

  private sign(method: string, key: string, type: string, ttl: number, name = ''): string {
    const expires = String(this.now() + ttl);
    const signature = hmacSign(this.secret, [method, key, type, name, expires].join('\n'));
    const query = new URLSearchParams({ key, type, name, expires, signature });
    return `${this.baseUrl}/files?${query}`;
  }

  async signUpload(key: string, type: string) {
    return this.sign('PUT', key, type, UPLOAD_TTL_MS);
  }

  async signDownload(key: string, name: string, type: string) {
    return this.sign('GET', key, type, DOWNLOAD_TTL_MS, name);
  }

  verify(
    method: string,
    q: { key: string; type: string; name: string; expires: string; signature: string },
  ): boolean {
    return (
      Number(q.expires) > this.now() &&
      hmacVerify(this.secret, [method, q.key, q.type, q.name, q.expires].join('\n'), q.signature)
    );
  }

  static disposition = contentDisposition;

  async putQuarantined(key: string, content: Buffer): Promise<void> {
    const target = this.file('quarantine', key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }

  async write(key: string, content: Buffer): Promise<void> {
    const target = this.file('clean', key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }

  read(area: Area, key: string): Promise<Buffer> {
    return readFile(this.file(area, key));
  }

  async promote(key: string): Promise<void> {
    const target = this.file('clean', key);
    await mkdir(path.dirname(target), { recursive: true });
    await rename(this.file('quarantine', key), target);
  }

  async discard(key: string): Promise<void> {
    await rm(this.file('quarantine', key), { force: true });
  }

  async remove(key: string): Promise<void> {
    await rm(this.file('clean', key), { force: true });
  }

  async exists(area: Area, key: string): Promise<boolean> {
    return stat(this.file(area, key)).then(
      () => true,
      () => false,
    );
  }
}

/** Azure Blob Storage through a managed identity: no account key exists anywhere. */
export class AzureBlobStorageAdapter implements StoragePort {
  private readonly service: BlobServiceClient;
  private readonly account: string;

  constructor(account: string, credential: TokenCredential) {
    this.account = account;
    this.service = new BlobServiceClient(`https://${account}.blob.core.windows.net`, credential);
  }

  private container(area: Area): ContainerClient {
    return this.service.getContainerClient(area);
  }

  private async sign(
    area: Area,
    key: string,
    permissions: string,
    ttl: number,
    extra: object,
  ): Promise<string> {
    const startsOn = new Date(Date.now() - 60_000);
    const expiresOn = new Date(Date.now() + ttl);
    const delegation = await this.service.getUserDelegationKey(startsOn, expiresOn);
    const sas = generateBlobSASQueryParameters(
      {
        containerName: area,
        blobName: key,
        permissions: BlobSASPermissions.parse(permissions),
        startsOn,
        expiresOn,
        ...extra,
      },
      delegation,
      this.account,
    );
    return `${this.container(area).getBlobClient(key).url}?${sas.toString()}`;
  }

  signUpload(key: string, contentType: string) {
    return this.sign('quarantine', key, 'cw', UPLOAD_TTL_MS, { contentType });
  }

  signDownload(key: string, fileName: string, contentType: string) {
    return this.sign('clean', key, 'r', DOWNLOAD_TTL_MS, {
      contentDisposition: contentDisposition(fileName),
      contentType,
    });
  }

  read(area: Area, key: string): Promise<Buffer> {
    return this.container(area).getBlobClient(key).downloadToBuffer();
  }

  async write(key: string, content: Buffer, contentType: string): Promise<void> {
    await this.container('clean')
      .getBlockBlobClient(key)
      .uploadData(content, { blobHTTPHeaders: { blobContentType: contentType } });
  }

  async promote(key: string): Promise<void> {
    const source = this.container('quarantine').getBlobClient(key);
    const properties = await source.getProperties();
    const content = await source.downloadToBuffer();
    await this.write(key, content, properties.contentType ?? 'application/octet-stream');
    await source.deleteIfExists();
  }

  async discard(key: string): Promise<void> {
    await this.container('quarantine').getBlobClient(key).deleteIfExists();
  }

  async remove(key: string): Promise<void> {
    await this.container('clean').getBlobClient(key).deleteIfExists();
  }

  exists(area: Area, key: string): Promise<boolean> {
    return this.container(area).getBlobClient(key).exists();
  }
}
