import { connect } from 'node:net';
import type { ScannerPort } from '@vetos/jobs';

/** The industry-standard harmless test string, split so this file is not itself flagged. */
const EICAR = ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join(
  '',
);

/** Development scanner: recognises only the EICAR test file. Refused in production by config. */
export class SignatureScannerAdapter implements ScannerPort {
  async scan(content: Buffer) {
    return content.includes(EICAR)
      ? { clean: false, signature: 'Eicar-Test-Signature' }
      : { clean: true };
  }
}

/** Streams the file to clamd with INSTREAM. */
export class ClamAvScannerAdapter implements ScannerPort {
  constructor(
    private readonly host: string,
    private readonly port: number,
  ) {}

  scan(content: Buffer): Promise<{ clean: boolean; signature?: string }> {
    return new Promise((resolve, reject) => {
      const socket = connect(this.port, this.host);
      let reply = '';
      socket.setTimeout(60_000, () => socket.destroy(new Error('ClamAV timed out')));
      socket.on('error', reject);
      socket.on('data', (d) => (reply += d.toString('utf8')));
      socket.on('end', () => {
        const text = reply.replaceAll('\0', '').trim();
        const found = /^stream: (.+) FOUND$/.exec(text);
        if (found?.[1]) resolve({ clean: false, signature: found[1] });
        else if (text === 'stream: OK') resolve({ clean: true });
        else reject(new Error(`Unexpected ClamAV reply: ${text}`));
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let i = 0; i < content.length; i += 65_536) {
          const chunk = content.subarray(i, i + 65_536);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.length);
          socket.write(size);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }
}
