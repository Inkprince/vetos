import type { IncomingMessage, Server, ServerResponse } from 'node:http';

export interface IdpOptions {
  issuer: string;
  audience: string;
  namespace: string;
  redirectHosts: string[];
  title?: string;
  note?: string;
}

export declare const PEOPLE: { sub: string; name: string; email: string; role: string }[];
export declare function createIdpHandler(
  options: IdpOptions,
): Promise<(req: IncomingMessage, res: ServerResponse) => Promise<void>>;
export declare function createIdp(options: IdpOptions): Promise<Server>;
