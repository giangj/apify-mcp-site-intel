export interface FetchResponse {
    url: string;
    status: number;
    ok: boolean;
    contentType: string;
    headers: Record<string, string>;
    body: string;
}

export type SafeFetcher = (
    rawUrl: string,
    options?: { timeoutMs?: number; maxBytes?: number },
) => Promise<FetchResponse>;

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_REDIRECTS = 5;
const USER_AGENT = 'AISiteIntelBot/1.0 (+https://github.com/giangj/apify-mcp-site-intel)';

function isPrivateIpv4(host: string): boolean {
    const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!match) return false;
    const octets = match.slice(1).map((n) => Number(n));
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return true;

    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
}

function isPrivateIpv6(host: string): boolean {
    const normalized = host.replace(/^\[|\]$/g, '').toLowerCase();
    if (normalized === '::1' || normalized === '::' || normalized === '0:0:0:0:0:0:0:1') {
        return true;
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
        return true;
    }
    if (normalized.startsWith('::ffff:')) {
        const mapped = normalized.slice('::ffff:'.length);
        if (isPrivateIpv4(mapped)) return true;
    }
    return false;
}

/**
 * Validates that a URL is strictly public HTTP/HTTPS and blocks SSRF targets
 * (localhost, local/internal hostnames, private IPv4/IPv6, cloud metadata).
 */
export function assertSafePublicUrl(rawUrl: string): URL {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl.trim());
    } catch {
        throw new Error(`Invalid URL: ${rawUrl}`);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Unsupported protocol "${parsed.protocol}". Only http: and https: are allowed.`);
    }

    if (parsed.username || parsed.password) {
        throw new Error('URLs containing embedded credentials are not allowed.');
    }

    const hostname = parsed.hostname.toLowerCase();
    if (!hostname) {
        throw new Error('URL hostname is empty.');
    }

    if (
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname.endsWith('.local') ||
        hostname.endsWith('.internal') ||
        hostname === 'metadata.google.internal'
    ) {
        throw new Error(`Blocked non-public hostname: ${hostname}`);
    }

    if (isPrivateIpv4(hostname) || isPrivateIpv6(hostname)) {
        throw new Error(`Blocked private or loopback IP address: ${hostname}`);
    }

    return parsed;
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<string> {
    if (!response.body) {
        return '';
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                const remaining = maxBytes - (total - value.byteLength);
                if (remaining > 0) {
                    chunks.push(value.slice(0, remaining));
                }
                break;
            }
            chunks.push(value);
        }
    } finally {
        reader.cancel().catch(() => undefined);
    }

    const merged = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Safely fetches a public HTTP/HTTPS resource with SSRF validation on every redirect hop,
 * strict timeout, and maximum byte limit.
 */
export const safeFetchText: SafeFetcher = async (rawUrl, options = {}) => {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;

    let currentUrl = assertSafePublicUrl(rawUrl).toString();

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const res = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
            headers: {
                'User-Agent': USER_AGENT,
                Accept: 'text/html,text/plain,application/xml,application/xhtml+xml;q=0.9,*/*;q=0.5',
            },
        });

        if (res.status >= 300 && res.status < 400) {
            const location = res.headers.get('location');
            if (!location) {
                throw new Error(`Redirect (${res.status}) missing Location header for ${currentUrl}`);
            }
            const nextUrl = new URL(location, currentUrl).toString();
            currentUrl = assertSafePublicUrl(nextUrl).toString();
            continue;
        }

        const headers: Record<string, string> = {};
        res.headers.forEach((value, key) => {
            headers[key.toLowerCase()] = value;
        });

        const body = await readBodyWithLimit(res, maxBytes);
        return {
            url: currentUrl,
            status: res.status,
            ok: res.ok,
            contentType: headers['content-type'] ?? '',
            headers,
            body,
        };
    }

    throw new Error(`Too many redirects while fetching ${rawUrl}`);
};
