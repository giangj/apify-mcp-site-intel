import { load } from 'cheerio';
import { assertSafePublicUrl, safeFetchText, type SafeFetcher } from './security.js';

export type CrawlerStatus = 'allowed' | 'disallowed' | 'unspecified';

export interface AiCrawlerPolicy {
    GPTBot: CrawlerStatus;
    ClaudeBot: CrawlerStatus;
    PerplexityBot: CrawlerStatus;
    'Google-Extended': CrawlerStatus;
    CCBot: CrawlerStatus;
}

export interface AuditInputSignals {
    hasLlmsTxt: boolean;
    hasRobotsTxt: boolean;
    aiCrawlers: AiCrawlerPolicy;
    hasSitemapXml: boolean;
    jsonLdCount: number;
    hasTitle: boolean;
    hasMetaDescription: boolean;
    hasCanonical: boolean;
    hasOpenGraph: boolean;
    wordCount: number;
    htmlBytes: number;
}

export interface AiReadinessAuditResult {
    url: string;
    finalUrl: string;
    origin: string;
    title: string | null;
    metaDescription: string | null;
    canonicalUrl: string | null;
    hasOpenGraph: boolean;
    hasLlmsTxt: boolean;
    llmsTxtLength: number;
    hasRobotsTxt: boolean;
    aiCrawlers: AiCrawlerPolicy;
    hasSitemapXml: boolean;
    jsonLdCount: number;
    wordCount: number;
    htmlBytes: number;
    aiReadinessScore: number;
    recommendations: string[];
}

export interface MarkdownExtractResult {
    url: string;
    finalUrl: string;
    title: string | null;
    markdown: string;
    wordCount: number;
    charCount: number;
    estimatedTokens: number;
    truncated: boolean;
}

export interface B2bSignalsResult {
    url: string;
    finalUrl: string;
    title: string | null;
    techStack: string[];
    pricingUrl: string | null;
    docsUrl: string | null;
    careersUrl: string | null;
    blogUrl: string | null;
    socialLinks: {
        github: string | null;
        linkedin: string | null;
        twitter: string | null;
        youtube: string | null;
    };
    publicEmails: string[];
}

export interface CompetitorCompareItem {
    url: string;
    ok: boolean;
    aiReadinessScore: number;
    hasLlmsTxt: boolean;
    hasSitemapXml: boolean;
    jsonLdCount: number;
    techStack: string[];
    wordCount: number;
    error: string | null;
}

export interface CompetitorCompareResult {
    comparedAt: string;
    totalDomains: number;
    successfulDomains: number;
    ranking: CompetitorCompareItem[];
    sharedTechStack: string[];
    llmsTxtAdoptionRate: number;
}

const TARGET_CRAWLERS: Array<keyof AiCrawlerPolicy> = [
    'GPTBot',
    'ClaudeBot',
    'PerplexityBot',
    'Google-Extended',
    'CCBot',
];

const IGNORED_EMAIL_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?)$/i;
const IGNORED_EMAIL_DOMAINS = new Set([
    'example.com',
    'example.org',
    'example.net',
    'sentry.io',
    'wixpress.com',
    'schema.org',
    'w3.org',
    'localhost',
]);

function isCleanPublicEmail(raw: string): boolean {
    const email = raw.trim().toLowerCase().split('?')[0];
    if (!email || email.length < 6 || email.length > 120) return false;
    const parts = email.split('@');
    if (parts.length !== 2) return false;
    const [, domain] = parts;
    if (!domain || !domain.includes('.')) return false;
    if (IGNORED_EMAIL_EXTENSIONS.test(email)) return false;
    if (IGNORED_EMAIL_DOMAINS.has(domain)) return false;
    if (domain.endsWith('.sentry.io') || domain.endsWith('.wixpress.com')) return false;
    return true;
}

function isSocialShareUrl(lowerUrl: string): boolean {
    return /linkedin\.com\/(?:sharearticle|sharing\/)|(?:twitter\.com|x\.com)\/(?:intent\/|share\b)|facebook\.com\/sharer(?:\.php)?/i.test(
        lowerUrl,
    );
}

interface TechRule {
    name: string;
    html?: RegExp;
    header?: { key: string; pattern: RegExp };
}

const TECH_RULES: TechRule[] = [
    { name: 'Next.js', html: /_next\/static|__NEXT_DATA__/i, header: { key: 'x-powered-by', pattern: /next\.js/i } },
    { name: 'React', html: /data-reactroot|__REACT_DEVTOOLS_GLOBAL_HOOK__|react-dom/i },
    { name: 'Astro', html: /astro-island|generator["'][^>]*content=["']Astro/i },
    { name: 'Vue.js', html: /data-v-[a-f0-9]{6,}|__VUE__|vue\.runtime/i },
    { name: 'Nuxt', html: /__NUXT__|\/_nuxt\//i },
    { name: 'WordPress', html: /wp-content\/|wp-includes\/|generator["'][^>]*WordPress/i },
    { name: 'Shopify', html: /cdn\.shopify\.com|Shopify\.theme/i, header: { key: 'x-shopid', pattern: /.+/ } },
    { name: 'Webflow', html: /data-wf-site|assets\.website-files\.com|webflow\.js/i },
    { name: 'Tailwind CSS', html: /tailwind|tw-[a-z0-9-]+/i },
    { name: 'Stripe', html: /js\.stripe\.com|stripe\.com\/v3/i },
    { name: 'Lemon Squeezy', html: /lemonsqueezy\.com|assets\.lemonsqueezy/i },
    { name: 'Paddle', html: /cdn\.paddle\.com|paddle\.js/i },
    { name: 'Cloudflare', html: /challenges\.cloudflare\.com|cloudflareinsights/i, header: { key: 'server', pattern: /cloudflare/i } },
    { name: 'Vercel', header: { key: 'server', pattern: /vercel/i }, html: /vercel-insights|\/_vercel\//i },
    { name: 'Netlify', header: { key: 'server', pattern: /netlify/i } },
    { name: 'Google Analytics / GTM', html: /googletagmanager\.com|google-analytics\.com|gtag\(/i },
    { name: 'Plausible', html: /plausible\.io\/js/i },
    { name: 'PostHog', html: /posthog\.com|us\.i\.posthog\.com/i },
    { name: 'HubSpot', html: /js\.hs-scripts\.com|hubspot\.com/i },
    { name: 'Intercom', html: /widget\.intercom\.io|Intercom\(/i },
    { name: 'Crisp', html: /client\.crisp\.chat/i },
    { name: 'Calendly', html: /assets\.calendly\.com|calendly\.com\//i },
    { name: 'Sentry', html: /browser\.sentry-cdn\.com|sentry\.io/i },
    { name: 'Segment', html: /cdn\.segment\.com\/analytics\.js/i },
];

function normalizeText(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}

export function countWords(text: string): number {
    const cleaned = normalizeText(text);
    if (!cleaned) return 0;
    return cleaned.split(' ').length;
}

export function estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / 4);
}

function tableToMarkdown($: ReturnType<typeof load>, tableEl: Parameters<ReturnType<typeof load>>[0]): string {
    const rows: string[][] = [];
    $(tableEl)
        .find('tr')
        .each((_, tr) => {
            const cells: string[] = [];
            $(tr)
                .children('th, td')
                .each((__, cell) => {
                    const cellText = normalizeText($(cell).text()).replace(/\|/g, '\\|');
                    cells.push(cellText);
                });
            if (cells.length > 0 && cells.some((c) => c.length > 0)) {
                rows.push(cells);
            }
        });
    if (rows.length === 0) return '';

    const colCount = Math.max(...rows.map((r) => r.length));
    const padRow = (r: string[]) =>
        `| ${Array.from({ length: colCount }, (_, i) => r[i] ?? '').join(' | ')} |`;
    const header = padRow(rows[0]);
    const divider = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
    const body = rows.slice(1).map(padRow);
    return [header, divider, ...body].join('\n');
}

/**
 * Converts HTML into clean, LLM-friendly Markdown while stripping noisy boilerplate.
 */
export function htmlToCleanMarkdown(
    html: string,
    maxChars = 12_000,
): { title: string | null; markdown: string; wordCount: number; charCount: number; estimatedTokens: number; truncated: boolean } {
    const $ = load(html);
    const title = normalizeText($('title').first().text()) || null;

    $('script, style, noscript, svg, iframe, template, nav, footer, aside, form button').remove();

    const root = $('main').length > 0 ? $('main').first() : $('article').length > 0 ? $('article').first() : $('body');
    const blocks: string[] = [];

    root.find('h1, h2, h3, h4, h5, h6, p, li, pre, blockquote, table').each((_, el) => {
        const node = $(el);
        const tag = el.tagName.toLowerCase();
        if (node.parents('pre, blockquote, table').length > 0 && tag !== 'pre' && tag !== 'table') return;

        if (tag === 'table') {
            const mdTable = tableToMarkdown($, el);
            if (mdTable) blocks.push(mdTable);
            return;
        }

        const rawText = tag === 'pre' ? node.text().trim() : normalizeText(node.text());
        if (!rawText) return;

        if (tag.startsWith('h')) {
            const level = Number(tag.slice(1));
            blocks.push(`${'#'.repeat(Math.min(6, Math.max(1, level)))} ${rawText}`);
        } else if (tag === 'li') {
            blocks.push(`- ${rawText}`);
        } else if (tag === 'blockquote') {
            blocks.push(`> ${rawText}`);
        } else if (tag === 'pre') {
            blocks.push(`\`\`\`\n${rawText}\n\`\`\``);
        } else {
            blocks.push(rawText);
        }
    });

    const rawMarkdown = blocks.length > 0 ? blocks.join('\n\n') : normalizeText(root.text());
    const safeLimit = Math.max(500, Math.min(50_000, maxChars));
    const truncated = rawMarkdown.length > safeLimit;
    const markdown = truncated ? `${rawMarkdown.slice(0, safeLimit).trimEnd()}\n\n...[truncated]` : rawMarkdown;

    return {
        title,
        markdown,
        wordCount: countWords(markdown),
        charCount: markdown.length,
        estimatedTokens: estimateTokens(markdown),
        truncated,
    };
}

/**
 * Detects public B2B tech-stack fingerprints from HTML and lower-cased HTTP headers.
 */
export function detectTechStack(html: string, headers: Record<string, string> = {}): string[] {
    const lowerHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
        lowerHeaders[k.toLowerCase()] = String(v);
    }

    const found = new Set<string>();
    for (const rule of TECH_RULES) {
        const matchedHtml = rule.html ? rule.html.test(html) : false;
        const matchedHeader = rule.header
            ? rule.header.pattern.test(lowerHeaders[rule.header.key] ?? '')
            : false;
        if (matchedHtml || matchedHeader) {
            found.add(rule.name);
        }
    }

    return Array.from(found).sort();
}

/**
 * Parses robots.txt rules for major AI crawlers.
 */
export function parseRobotsAiCrawlers(robotsTxt: string | null): AiCrawlerPolicy {
    const policy: AiCrawlerPolicy = {
        GPTBot: 'unspecified',
        ClaudeBot: 'unspecified',
        PerplexityBot: 'unspecified',
        'Google-Extended': 'unspecified',
        CCBot: 'unspecified',
    };

    if (!robotsTxt || !robotsTxt.trim()) return policy;

    const groups: Array<{ agents: string[]; rules: Array<{ type: 'allow' | 'disallow'; path: string }> }> = [];
    let current: { agents: string[]; rules: Array<{ type: 'allow' | 'disallow'; path: string }> } | null = null;

    for (const rawLine of robotsTxt.split(/\r?\n/)) {
        const line = rawLine.replace(/#.*$/, '').trim();
        if (!line) {
            if (current && current.rules.length > 0) {
                groups.push(current);
                current = null;
            }
            continue;
        }
        const colonIdx = line.indexOf(':');
        if (colonIdx === -1) continue;
        const directive = line.slice(0, colonIdx).trim().toLowerCase();
        const value = line.slice(colonIdx + 1).trim();

        if (directive === 'user-agent') {
            if (!current || current.rules.length > 0) {
                if (current) groups.push(current);
                current = { agents: [], rules: [] };
            }
            current.agents.push(value.toLowerCase());
        } else if (current && (directive === 'allow' || directive === 'disallow')) {
            current.rules.push({ type: directive, path: value });
        }
    }
    if (current) groups.push(current);

    for (const crawler of TARGET_CRAWLERS) {
        const targetLower = crawler.toLowerCase();
        const specificGroup = groups.find((g) => g.agents.includes(targetLower));
        const wildcardGroup = groups.find((g) => g.agents.includes('*'));
        const matched = specificGroup ?? wildcardGroup;
        if (!matched || matched.rules.length === 0) continue;

        const blocksRoot = matched.rules.some((r) => r.type === 'disallow' && r.path === '/');
        const allowsRoot = matched.rules.some((r) => r.type === 'allow' && (r.path === '/' || r.path === ''));
        const emptyDisallow = matched.rules.some((r) => r.type === 'disallow' && r.path === '');

        if (allowsRoot || emptyDisallow) {
            policy[crawler] = 'allowed';
        } else if (blocksRoot) {
            policy[crawler] = 'disallowed';
        } else {
            policy[crawler] = 'allowed';
        }
    }

    return policy;
}

/**
 * Scores a website's AI-readiness from 0 to 100 with transparent weighting and actionable advice.
 */
export function computeAiReadinessScore(signals: AuditInputSignals): {
    score: number;
    recommendations: string[];
} {
    let score = 0;
    const recommendations: string[] = [];

    if (signals.hasLlmsTxt) {
        score += 25;
    } else {
        recommendations.push('Publish /llms.txt summarizing key documentation, pricing, and API endpoints for AI agents.');
    }

    if (signals.hasRobotsTxt) {
        score += 8;
        const values = Object.values(signals.aiCrawlers);
        const explicitlyDeclared = values.filter((v) => v !== 'unspecified').length;
        const disallowedCount = values.filter((v) => v === 'disallowed').length;
        if (explicitlyDeclared >= 2 && disallowedCount === 0) {
            score += 7;
        } else if (disallowedCount === 0) {
            score += 4;
            recommendations.push('Explicitly declare Allow/Disallow policies for GPTBot, ClaudeBot, and PerplexityBot in robots.txt.');
        } else {
            recommendations.push('Review robots.txt: some major AI crawlers are currently disallowed from crawling "/".');
        }
    } else {
        recommendations.push('Add /robots.txt with explicit AI crawler directives and a Sitemap reference.');
    }

    if (signals.hasSitemapXml) {
        score += 10;
    } else {
        recommendations.push('Expose /sitemap.xml so search engines and AI indexers can discover all public pages.');
    }

    if (signals.jsonLdCount > 0) {
        score += 15;
    } else {
        recommendations.push('Add schema.org JSON-LD structured data (Organization, Product, SoftwareApplication, or FAQPage).');
    }

    if (signals.hasTitle) score += 5;
    else recommendations.push('Add a clear, descriptive <title> tag.');

    if (signals.hasMetaDescription) score += 5;
    else recommendations.push('Add a <meta name="description"> summarizing the core value proposition.');

    if (signals.hasCanonical) score += 5;
    else recommendations.push('Set a <link rel="canonical"> URL to prevent duplicate indexing.');

    if (signals.hasOpenGraph) score += 5;
    else recommendations.push('Add Open Graph tags (og:title, og:description) for clean previews.');

    if (signals.wordCount >= 150) {
        score += 10;
    } else if (signals.wordCount >= 50) {
        score += 5;
        recommendations.push('Increase meaningful server-rendered text content (>=150 words) for stronger LLM comprehension.');
    } else {
        recommendations.push('Ensure primary content is server-rendered rather than hidden behind client-only JavaScript.');
    }

    if (signals.htmlBytes > 0 && signals.htmlBytes <= 500_000) {
        score += 5;
    } else if (signals.htmlBytes > 500_000) {
        recommendations.push('Reduce raw HTML payload below 500KB to lower crawling and token overhead.');
    }

    return {
        score: Math.min(100, Math.max(0, score)),
        recommendations,
    };
}

function resolveOptionalLink(baseUrl: string, candidate: string | undefined): string | null {
    if (!candidate) return null;
    try {
        const resolved = new URL(candidate, baseUrl);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
        return resolved.toString();
    } catch {
        return null;
    }
}

/**
 * Pure parser that extracts public B2B signals from HTML and headers.
 */
export function extractB2bSignalsFromHtml(
    baseUrl: string,
    html: string,
    headers: Record<string, string> = {},
): Omit<B2bSignalsResult, 'url' | 'finalUrl'> {
    const $ = load(html);
    const title = normalizeText($('title').first().text()) || null;
    const techStack = detectTechStack(html, headers);

    let pricingUrl: string | null = null;
    let docsUrl: string | null = null;
    let careersUrl: string | null = null;
    let blogUrl: string | null = null;
    const socialLinks = {
        github: null as string | null,
        linkedin: null as string | null,
        twitter: null as string | null,
        youtube: null as string | null,
    };
    const emailSet = new Set<string>();

    $('a[href]').each((_, el) => {
        const href = ($(el).attr('href') ?? '').trim();
        const text = normalizeText($(el).text()).toLowerCase();
        if (!href) return;

        if (href.toLowerCase().startsWith('mailto:')) {
            const addr = href.slice(7).split('?')[0].trim().toLowerCase();
            if (isCleanPublicEmail(addr)) {
                emailSet.add(addr);
            }
            return;
        }

        const resolved = resolveOptionalLink(baseUrl, href);
        if (!resolved) return;
        const lowerUrl = resolved.toLowerCase();

        if (!pricingUrl && (/\/pricing(\b|\/|$)/.test(lowerUrl) || text === 'pricing')) {
            pricingUrl = resolved;
        }
        if (!docsUrl && (/\/docs(\b|\/|$)|\/documentation(\b|\/|$)|^https?:\/\/docs\./.test(lowerUrl) || text === 'docs')) {
            docsUrl = resolved;
        }
        if (!careersUrl && (/\/careers?(\b|\/|$)|\/jobs(\b|\/|$)/.test(lowerUrl) || text === 'careers')) {
            careersUrl = resolved;
        }
        if (!blogUrl && (/\/blog(\b|\/|$)/.test(lowerUrl) || text === 'blog')) {
            blogUrl = resolved;
        }

        if (!isSocialShareUrl(lowerUrl)) {
            if (!socialLinks.github && lowerUrl.includes('github.com/')) socialLinks.github = resolved;
            if (lowerUrl.includes('linkedin.com/')) {
                if (!socialLinks.linkedin || (!socialLinks.linkedin.toLowerCase().includes('/company/') && lowerUrl.includes('/company/'))) {
                    socialLinks.linkedin = resolved;
                }
            }
            if (!socialLinks.twitter && (lowerUrl.includes('twitter.com/') || lowerUrl.includes('x.com/'))) {
                socialLinks.twitter = resolved;
            }
            if (!socialLinks.youtube && lowerUrl.includes('youtube.com/')) socialLinks.youtube = resolved;
        }
    });

    const visibleClone = load(html);
    visibleClone('script, style, noscript, svg').remove();
    const visibleText = visibleClone('body').text() ?? '';
    const emailMatches = visibleText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
    for (const rawEmail of emailMatches) {
        const cleaned = rawEmail.toLowerCase();
        if (isCleanPublicEmail(cleaned)) {
            emailSet.add(cleaned);
        }
    }

    return {
        title,
        techStack,
        pricingUrl,
        docsUrl,
        careersUrl,
        blogUrl,
        socialLinks,
        publicEmails: Array.from(emailSet).slice(0, 10),
    };
}

export async function auditAiReadiness(
    rawUrl: string,
    fetcher: SafeFetcher = safeFetchText,
): Promise<AiReadinessAuditResult> {
    const parsed = assertSafePublicUrl(rawUrl);
    const origin = parsed.origin;

    const pageRes = await fetcher(parsed.toString());
    if (!pageRes.ok) {
        throw new Error(`HTTP ${pageRes.status} while fetching ${parsed.toString()}`);
    }

    const [llmsRes, robotsRes, sitemapRes] = await Promise.allSettled([
        fetcher(`${origin}/llms.txt`, { timeoutMs: 6_000, maxBytes: 256 * 1024 }),
        fetcher(`${origin}/robots.txt`, { timeoutMs: 6_000, maxBytes: 256 * 1024 }),
        fetcher(`${origin}/sitemap.xml`, { timeoutMs: 6_000, maxBytes: 256 * 1024 }),
    ]);

    const llmsBody = llmsRes.status === 'fulfilled' && llmsRes.value.ok ? llmsRes.value.body.trim() : '';
    const robotsBody = robotsRes.status === 'fulfilled' && robotsRes.value.ok ? robotsRes.value.body : null;
    const sitemapOk =
        sitemapRes.status === 'fulfilled' &&
        sitemapRes.value.ok &&
        /<(urlset|sitemapindex)\b/i.test(sitemapRes.value.body);

    const $ = load(pageRes.body);
    const title = normalizeText($('title').first().text()) || null;
    const metaDescription = normalizeText($('meta[name="description"]').attr('content') ?? '') || null;
    const canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() || null;
    const hasOpenGraph = $('meta[property="og:title"]').length > 0 || $('meta[property="og:description"]').length > 0;
    const jsonLdCount = $('script[type="application/ld+json"]').length;

    const md = htmlToCleanMarkdown(pageRes.body, 50_000);
    const aiCrawlers = parseRobotsAiCrawlers(robotsBody);
    const hasLlmsTxt = llmsBody.length >= 20 && !/^<!doctype html/i.test(llmsBody);
    const htmlBytes = Buffer.byteLength(pageRes.body, 'utf8');

    const { score, recommendations } = computeAiReadinessScore({
        hasLlmsTxt,
        hasRobotsTxt: Boolean(robotsBody && robotsBody.trim().length > 0),
        aiCrawlers,
        hasSitemapXml: sitemapOk,
        jsonLdCount,
        hasTitle: Boolean(title),
        hasMetaDescription: Boolean(metaDescription),
        hasCanonical: Boolean(canonicalUrl),
        hasOpenGraph,
        wordCount: md.wordCount,
        htmlBytes,
    });

    return {
        url: parsed.toString(),
        finalUrl: pageRes.url,
        origin,
        title,
        metaDescription,
        canonicalUrl,
        hasOpenGraph,
        hasLlmsTxt,
        llmsTxtLength: hasLlmsTxt ? llmsBody.length : 0,
        hasRobotsTxt: Boolean(robotsBody && robotsBody.trim().length > 0),
        aiCrawlers,
        hasSitemapXml: sitemapOk,
        jsonLdCount,
        wordCount: md.wordCount,
        htmlBytes,
        aiReadinessScore: score,
        recommendations,
    };
}

export async function extractCleanMarkdown(
    rawUrl: string,
    maxChars = 12_000,
    fetcher: SafeFetcher = safeFetchText,
): Promise<MarkdownExtractResult> {
    const parsed = assertSafePublicUrl(rawUrl);
    const pageRes = await fetcher(parsed.toString());
    if (!pageRes.ok) {
        throw new Error(`HTTP ${pageRes.status} while fetching ${parsed.toString()}`);
    }

    const md = htmlToCleanMarkdown(pageRes.body, maxChars);
    return {
        url: parsed.toString(),
        finalUrl: pageRes.url,
        title: md.title,
        markdown: md.markdown,
        wordCount: md.wordCount,
        charCount: md.charCount,
        estimatedTokens: md.estimatedTokens,
        truncated: md.truncated,
    };
}

export async function extractB2bSignals(
    rawUrl: string,
    fetcher: SafeFetcher = safeFetchText,
): Promise<B2bSignalsResult> {
    const parsed = assertSafePublicUrl(rawUrl);
    const pageRes = await fetcher(parsed.toString());
    if (!pageRes.ok) {
        throw new Error(`HTTP ${pageRes.status} while fetching ${parsed.toString()}`);
    }

    const signals = extractB2bSignalsFromHtml(pageRes.url, pageRes.body, pageRes.headers);
    return {
        url: parsed.toString(),
        finalUrl: pageRes.url,
        ...signals,
    };
}

export async function compareCompetitors(
    rawUrls: string[],
    fetcher: SafeFetcher = safeFetchText,
): Promise<CompetitorCompareResult> {
    const uniqueUrls = Array.from(new Set(rawUrls.map((u) => u.trim()).filter(Boolean))).slice(0, 10);
    if (uniqueUrls.length < 2) {
        throw new Error('Provide at least 2 distinct public URLs to compare.');
    }

    const items: CompetitorCompareItem[] = await Promise.all(
        uniqueUrls.map(async (url): Promise<CompetitorCompareItem> => {
            try {
                const parsed = assertSafePublicUrl(url);
                const pageRes = await fetcher(parsed.toString());
                if (!pageRes.ok) {
                    throw new Error(`HTTP ${pageRes.status}`);
                }
                const [audit, signals] = await Promise.all([
                    auditAiReadiness(parsed.toString(), async (u, opts) => {
                        if (u === parsed.toString()) return pageRes;
                        return fetcher(u, opts);
                    }),
                    Promise.resolve(extractB2bSignalsFromHtml(pageRes.url, pageRes.body, pageRes.headers)),
                ]);
                return {
                    url: parsed.toString(),
                    ok: true,
                    aiReadinessScore: audit.aiReadinessScore,
                    hasLlmsTxt: audit.hasLlmsTxt,
                    hasSitemapXml: audit.hasSitemapXml,
                    jsonLdCount: audit.jsonLdCount,
                    techStack: signals.techStack,
                    wordCount: audit.wordCount,
                    error: null,
                };
            } catch (error) {
                return {
                    url,
                    ok: false,
                    aiReadinessScore: 0,
                    hasLlmsTxt: false,
                    hasSitemapXml: false,
                    jsonLdCount: 0,
                    techStack: [],
                    wordCount: 0,
                    error: error instanceof Error ? error.message : String(error),
                };
            }
        }),
    );

    const successful = items.filter((i) => i.ok);
    const techCounts = new Map<string, number>();
    for (const item of successful) {
        for (const tech of item.techStack) {
            techCounts.set(tech, (techCounts.get(tech) ?? 0) + 1);
        }
    }

    const sharedTechStack = Array.from(techCounts.entries())
        .filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([tech]) => tech);

    const llmsAdoption =
        successful.length > 0
            ? Number(((successful.filter((i) => i.hasLlmsTxt).length / successful.length) * 100).toFixed(1))
            : 0;

    return {
        comparedAt: new Date().toISOString(),
        totalDomains: items.length,
        successfulDomains: successful.length,
        ranking: items.sort((a, b) => b.aiReadinessScore - a.aiReadinessScore),
        sharedTechStack,
        llmsTxtAdoptionRate: llmsAdoption,
    };
}
