import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    auditAiReadiness,
    compareCompetitors,
    computeAiReadinessScore,
    detectTechStack,
    extractB2bSignalsFromHtml,
    htmlToCleanMarkdown,
    parseRobotsAiCrawlers,
} from '../src/analyzer.js';
import { createExpressApp, createMcpServer } from '../src/mcpServer.js';
import { assertSafePublicUrl, type FetchResponse, type SafeFetcher } from '../src/security.js';

const SAMPLE_HTML = `<!doctype html>
<html>
  <head>
    <title>Acme AI Cloud — Workflow Automation</title>
    <meta name="description" content="Fast serverless workflow automation for modern B2B teams." />
    <link rel="canonical" href="https://acme.example.com/" />
    <meta property="og:title" content="Acme AI Cloud" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"Acme"}</script>
    <script src="https://js.stripe.com/v3/"></script>
    <script src="https://plausible.io/js/script.js"></script>
    <link rel="stylesheet" href="/_next/static/chunks/app.css" />
  </head>
  <body>
    <nav><a href="/pricing">Pricing</a><a href="/docs">Docs</a></nav>
    <main>
      <h1>Automate B2B Operations</h1>
      <p>Acme helps engineering teams orchestrate reliable pipelines with transparent unit economics. ${'automation workflow metrics observability '.repeat(40)}</p>
      <ul>
        <li>Zero-maintenance webhook triggers</li>
        <li>Built-in retries and logging</li>
      </ul>
      <a href="/careers">Careers</a>
      <a href="/blog">Blog</a>
      <a href="https://github.com/acme">GitHub</a>
      <a href="https://www.linkedin.com/company/acme">LinkedIn</a>
      <a href="mailto:hello@acme.example.com">Contact</a>
      <img src="/logo@2x.png" alt="logo" />
    </main>
    <footer>Copyright Acme</footer>
    <script>console.log('ignored');</script>
  </body>
</html>`;

function makeMockFetcher(map: Record<string, Partial<FetchResponse>>): SafeFetcher {
    return async (url) => {
        const hit = map[url];
        if (!hit) {
            return {
                url,
                status: 404,
                ok: false,
                contentType: 'text/plain',
                headers: {},
                body: 'Not found',
            };
        }
        return {
            url: hit.url ?? url,
            status: hit.status ?? 200,
            ok: hit.ok ?? true,
            contentType: hit.contentType ?? 'text/html',
            headers: hit.headers ?? { server: 'cloudflare' },
            body: hit.body ?? '',
        };
    };
}

let runningServer: Server | null = null;
afterEach(async () => {
    if (runningServer) {
        await new Promise<void>((resolve) => runningServer!.close(() => resolve()));
        runningServer = null;
    }
});

describe('SSRF security guard', () => {
    it('blocks localhost, private IPs, metadata endpoints, and non-HTTP protocols', () => {
        const blocked = [
            'http://localhost:3000',
            'http://127.0.0.1/admin',
            'http://169.254.169.254/latest/meta-data/',
            'http://10.0.0.5/internal',
            'http://172.16.0.1/',
            'http://192.168.1.10/',
            'http://[::1]:8080/',
            'file:///etc/passwd',
            'ftp://example.com/file',
            'https://user:pass@example.com/',
        ];
        for (const url of blocked) {
            expect(() => assertSafePublicUrl(url), `expected blocked: ${url}`).toThrow();
        }
    });

    it('allows valid public HTTP/HTTPS URLs', () => {
        expect(assertSafePublicUrl('https://apify.com/store').origin).toBe('https://apify.com');
        expect(assertSafePublicUrl('http://example.com/').hostname).toBe('example.com');
    });
});

describe('Core analyzers', () => {
    it('extracts clean Markdown and strips nav/footer/script boilerplate', () => {
        const res = htmlToCleanMarkdown(SAMPLE_HTML);
        expect(res.title).toContain('Acme AI Cloud');
        expect(res.markdown).toContain('# Automate B2B Operations');
        expect(res.markdown).toContain('- Zero-maintenance webhook triggers');
        expect(res.markdown).not.toContain('console.log');
        expect(res.markdown).not.toContain('Copyright Acme');
        expect(res.wordCount).toBeGreaterThan(100);
        expect(res.estimatedTokens).toBeGreaterThan(100);
    });

    it('detects public B2B tech stack and links while ignoring image filenames as emails', () => {
        const signals = extractB2bSignalsFromHtml('https://acme.example.com/', SAMPLE_HTML, {
            server: 'Vercel',
        });
        expect(signals.techStack).toEqual(
            expect.arrayContaining(['Next.js', 'Plausible', 'Stripe', 'Vercel']),
        );
        expect(signals.pricingUrl).toBe('https://acme.example.com/pricing');
        expect(signals.docsUrl).toBe('https://acme.example.com/docs');
        expect(signals.careersUrl).toBe('https://acme.example.com/careers');
        expect(signals.blogUrl).toBe('https://acme.example.com/blog');
        expect(signals.socialLinks.github).toBe('https://github.com/acme');
        expect(signals.publicEmails).toEqual(['hello@acme.example.com']);
    });

    it('renders HTML tables as GFM Markdown tables and filters script/junk emails & social share URLs', () => {
        const tableHtml = `<!doctype html><html><head><title>Pricing</title></head><body><main>
            <h1>Plans</h1>
            <table>
                <thead><tr><th>Plan</th><th>Price | Info</th></tr></thead>
                <tbody><tr><td>Starter</td><td>$10/mo</td></tr><tr><td>Pro</td><td>$49/mo</td></tr></tbody>
            </table>
            <script>const err = "leak@sentry.io"; const demo = "user@example.com";</script>
            <a href="https://www.linkedin.com/sharing/share-offsite/?url=https://acme.io">Share</a>
            <a href="https://www.linkedin.com/company/acme-io">Company</a>
            <a href="https://twitter.com/intent/tweet?text=hi">Tweet</a>
            <a href="https://x.com/acmeio">X</a>
            <p>Email sales@acme.io</p>
        </main></body></html>`;

        const md = htmlToCleanMarkdown(tableHtml);
        expect(md.markdown).toContain('| Plan | Price \\| Info |');
        expect(md.markdown).toContain('| --- | --- |');
        expect(md.markdown).toContain('| Starter | $10/mo |');
        expect(md.markdown).toContain('| Pro | $49/mo |');

        const sig = extractB2bSignalsFromHtml('https://acme.io/', tableHtml, {});
        expect(sig.publicEmails).toEqual(['sales@acme.io']);
        expect(sig.socialLinks.linkedin).toBe('https://www.linkedin.com/company/acme-io');
        expect(sig.socialLinks.twitter).toBe('https://x.com/acmeio');
    });

    it('parses robots.txt AI crawler policies accurately', () => {
        const robots = [
            'User-agent: GPTBot',
            'Allow: /',
            '',
            'User-agent: ClaudeBot',
            'Disallow: /',
            '',
            'User-agent: PerplexityBot',
            'Allow: /',
        ].join('\n');
        const policy = parseRobotsAiCrawlers(robots);
        expect(policy.GPTBot).toBe('allowed');
        expect(policy.ClaudeBot).toBe('disallowed');
        expect(policy.PerplexityBot).toBe('allowed');
    });

    it('computes high AI readiness score when all signals are present', () => {
        const { score, recommendations } = computeAiReadinessScore({
            hasLlmsTxt: true,
            hasRobotsTxt: true,
            aiCrawlers: {
                GPTBot: 'allowed',
                ClaudeBot: 'allowed',
                PerplexityBot: 'allowed',
                'Google-Extended': 'allowed',
                CCBot: 'unspecified',
            },
            hasSitemapXml: true,
            jsonLdCount: 1,
            hasTitle: true,
            hasMetaDescription: true,
            hasCanonical: true,
            hasOpenGraph: true,
            wordCount: 300,
            htmlBytes: 50_000,
        });
        expect(score).toBe(100);
        expect(recommendations).toHaveLength(0);
    });

    it('runs full audit and competitor comparison with mocked fetcher', async () => {
        const fetcher = makeMockFetcher({
            'https://acme.example.com/': { body: SAMPLE_HTML },
            'https://acme.example.com/llms.txt': {
                body: '# Acme AI\n> Documentation and API overview for AI agents.',
            },
            'https://acme.example.com/robots.txt': {
                body: 'User-agent: GPTBot\nAllow: /\nUser-agent: ClaudeBot\nAllow: /',
            },
            'https://acme.example.com/sitemap.xml': {
                body: '<urlset><url><loc>https://acme.example.com/</loc></url></urlset>',
            },
            'https://rival.example.com/': {
                body: '<html><head><title>Rival</title><script src="https://js.stripe.com/v3/"></script></head><body><p>Minimal page</p></body></html>',
            },
        });

        const audit = await auditAiReadiness('https://acme.example.com/', fetcher);
        expect(audit.aiReadinessScore).toBe(100);
        expect(audit.hasLlmsTxt).toBe(true);

        const cmp = await compareCompetitors(
            ['https://acme.example.com/', 'https://rival.example.com/'],
            fetcher,
        );
        expect(cmp.successfulDomains).toBe(2);
        expect(cmp.ranking[0].url).toBe('https://acme.example.com/');
        expect(cmp.sharedTechStack).toContain('Stripe');
        expect(cmp.llmsTxtAdoptionRate).toBe(50);
    });
});

describe('MCP Server & zero-charge-on-error', () => {
    it('does not charge PPE when upstream fetch fails, and serves readiness probe + tools/list', async () => {
        const chargeFn = vi.fn(async () => undefined);
        const failingFetcher: SafeFetcher = async () => {
            throw new Error('Upstream connection reset');
        };

        // Ensure standalone createMcpServer works cleanly
        expect(createMcpServer({ fetcher: failingFetcher, chargeFn })).toBeTruthy();

        const app = createExpressApp({ fetcher: failingFetcher, chargeFn });
        await new Promise<void>((resolve) => {
            runningServer = app.listen(0, () => resolve());
        });
        const port = (runningServer!.address() as AddressInfo).port;
        const base = `http://127.0.0.1:${port}`;

        const probeRes = await fetch(`${base}/`, {
            headers: { 'x-apify-container-server-readiness-probe': '1' },
        });
        expect(probeRes.status).toBe(200);
        expect((await probeRes.text()).trim()).toBe('ok');

        const listRes = await fetch(`${base}/mcp`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/list',
                params: {},
            }),
        });
        expect(listRes.status).toBe(200);
        const listText = await listRes.text();
        expect(listText).toContain('audit_ai_readiness');
        expect(listText).toContain('extract_clean_markdown');
        expect(listText).toContain('extract_b2b_signals');
        expect(listText).toContain('compare_competitors');

        const callRes = await fetch(`${base}/mcp`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 2,
                method: 'tools/call',
                params: {
                    name: 'audit_ai_readiness',
                    arguments: { url: 'https://broken.example.com' },
                },
            }),
        });
        expect(callRes.status).toBe(200);
        const callText = await callRes.text();
        expect(callText).toContain('not charged');
        expect(chargeFn).toHaveBeenCalledTimes(0);
    });
});
