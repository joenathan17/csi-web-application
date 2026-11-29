import pino, { type DestinationStream, type LoggerOptions } from 'pino';
import { readFileSync } from 'node:fs';

const version = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const safeCode = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[A-Z0-9_]{1,64}$/.test(value) ? value : undefined;

export function applicationLoggerOptions(): LoggerOptions {
  return {
    level: process.env.LOG_LEVEL ?? 'info',
    base: { app: 'csi-web-application', version, environment: process.env.NODE_ENV ?? 'development' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'password', 'passwordHash', 'password_hash', 'token', 'invitationToken', 'otp', 'code',
        'secret', 'appSecret', 'bridgeToken', 'authorization', 'cookie', 'session',
        '*.password', '*.passwordHash', '*.password_hash', '*.token', '*.invitationToken',
        '*.otp', '*.secret', '*.appSecret', '*.bridgeToken', '*.authorization', '*.cookie',
        'req.headers', 'req.body', 'res.headers', 'body', 'answers', 'credentials',
      ],
      censor: '[REDACTED]',
    },
    serializers: {
      req(request: { id?: unknown; method?: unknown; routeOptions?: { url?: unknown } }) {
        return {
          id: typeof request.id === 'string' ? request.id : undefined,
          method: typeof request.method === 'string' ? request.method : undefined,
          route: typeof request.routeOptions?.url === 'string' ? request.routeOptions.url : 'unmatched',
        };
      },
      res(response: { statusCode?: unknown }) {
        return { statusCode: typeof response.statusCode === 'number' ? response.statusCode : undefined };
      },
      err(error: unknown) {
        // Raw exception messages, stacks and causes may contain SQL, tokens, or provider payloads.
        if (!error || typeof error !== 'object') return { category: 'Error' };
        const candidate = error as { name?: unknown; code?: unknown };
        const category = ['Error', 'TypeError', 'RangeError', 'TimeoutError', 'AbortError', 'ZodError'].includes(String(candidate.name))
          ? String(candidate.name) : 'Error';
        return { category, code: safeCode(candidate.code) };
      },
    },
  };
}

export function createApplicationLogger(destination?: DestinationStream) {
  const options = applicationLoggerOptions();
  return destination ? pino(options, destination) : pino(options);
}
