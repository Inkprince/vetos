import { Controller, Get, Inject, Module, Put, Query, Req, Res } from '@nestjs/common';
import { Public } from '@vetos/auth/nest';
import type { Request, Response } from 'express';
import { LocalStorageAdapter } from '../../adapters/storage';
import { STORAGE } from '../../common/tokens';

interface SignedQuery {
  key: string;
  type: string;
  name: string;
  expires: string;
  signature: string;
}

const MAX_BYTES = 100_000_000;

/**
 * Serves signed local-storage URLs. @Public because the signature is the credential, exactly as with
 * an Azure SAS URL. With the Azure adapter the browser talks to Blob Storage and these answer 404.
 */
@Public()
@Controller('files')
export class FilesController {
  constructor(@Inject(STORAGE) private readonly storage: unknown) {}

  private local(): LocalStorageAdapter | null {
    return this.storage instanceof LocalStorageAdapter ? this.storage : null;
  }

  private valid(method: string, q: Partial<SignedQuery>): q is SignedQuery {
    const complete = [q.key, q.type, q.expires, q.signature].every(
      (v) => typeof v === 'string' && v.length > 0,
    );
    return (
      complete &&
      typeof q.name === 'string' &&
      (this.local()?.verify(method, q as SignedQuery) ?? false)
    );
  }

  @Put()
  async upload(
    @Query() query: Partial<SignedQuery>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const storage = this.local();
    if (!storage || !this.valid('PUT', query)) {
      res.status(storage ? 403 : 404).end();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_BYTES) {
        res.status(413).end();
        return;
      }
      chunks.push(chunk);
    }
    await storage.putQuarantined(query.key, Buffer.concat(chunks));
    res.status(201).end();
  }

  @Get()
  async download(@Query() query: Partial<SignedQuery>, @Res() res: Response): Promise<void> {
    const storage = this.local();
    if (!storage || !this.valid('GET', query)) {
      res.status(storage ? 403 : 404).end();
      return;
    }
    if (!(await storage.exists('clean', query.key))) {
      res.status(404).end();
      return;
    }
    res.setHeader('content-type', query.type);
    res.setHeader('content-disposition', LocalStorageAdapter.disposition(query.name || 'file'));
    res.setHeader('cache-control', 'private, no-store');
    res.send(await storage.read('clean', query.key));
  }
}

@Module({ controllers: [FilesController] })
export class FilesModule {}
