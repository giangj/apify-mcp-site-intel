import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
    auditAiReadiness,
    compareCompetitors,
    extractB2bSignals,
    extractCleanMarkdown,
} from './analyzer.js';
import { chargeEventSafe, type ChargeFn } from './billing.js';
import { safeFetchText, type SafeFetcher } from './security.js';

export interface McpServerDeps {
    fetcher?: SafeFetcher;
    chargeFn?: ChargeFn;
}

export const TOOL_NAMES = [
    'audit_ai_readiness',
    'extract_clean_markdown',
    'extract_b2b_signals',
    'compare_competitors',
] as const;

function jsonResult(payload: Record<string, unknown>): CallToolResult {
    return {
        content: [
            {
                type: 'text',
                text: JSON.stringify(payload, null, 2),
            },
        ],
        structuredContent: payload,
    };
}

function errorResult(message: string): CallToolResult {
    return {
        isError: true,
        content: [
            {
                type: 'text',
                text: `Error (not charged): ${message}`,
            },
        ],
    };
}

export function createMcpServer(deps: McpServerDeps = {}): McpServer {
    const fetcher = deps.fetcher ?? safeFetchText;
    const chargeFn = deps.chargeFn ?? chargeEventSafe;

    const server = new McpServer(
        {
            name: 'ai-site-intel-mcp',
            version: '1.0.0',
        },
        { capabilities: { logging: {} } },
    );

    server.registerTool(
        'audit_ai_readiness',
        {
            description:
                'Audits a public website for AI readiness (0-100 score): llms.txt, robots.txt AI crawler rules, sitemap.xml, JSON-LD, SEO tags, and prioritized recommendations. Never charged on error.',
            inputSchema: {
                url: z.string().url().describe('Public HTTP/HTTPS URL to audit, e.g. https://apify.com'),
            },
        },
        async ({ url }) => {
            try {
                const result = await auditAiReadiness(url, fetcher);
                await chargeFn('site-audit', 1);
                return jsonResult(result as unknown as Record<string, unknown>);
            } catch (error) {
                return errorResult(error instanceof Error ? error.message : String(error));
            }
        },
    );

    server.registerTool(
        'extract_clean_markdown',
        {
            description:
                'Extracts clean, boilerplate-stripped Markdown from a public webpage with word count and token estimate. Never charged on error.',
            inputSchema: {
                url: z.string().url().describe('Public HTTP/HTTPS URL to extract'),
                maxChars: z
                    .number()
                    .int()
                    .min(500)
                    .max(50_000)
                    .optional()
                    .default(12_000)
                    .describe('Maximum characters of Markdown to return (500-50000)'),
            },
        },
        async ({ url, maxChars }) => {
            try {
                const result = await extractCleanMarkdown(url, maxChars, fetcher);
                await chargeFn('markdown-extract', 1);
                return jsonResult(result as unknown as Record<string, unknown>);
            } catch (error) {
                return errorResult(error instanceof Error ? error.message : String(error));
            }
        },
    );

    server.registerTool(
        'extract_b2b_signals',
        {
            description:
                'Extracts public B2B signals including 20+ tech-stack fingerprints, pricing/docs/careers/blog links, social links, and public mailto emails. Never charged on error.',
            inputSchema: {
                url: z.string().url().describe('Public HTTP/HTTPS company URL'),
            },
        },
        async ({ url }) => {
            try {
                const result = await extractB2bSignals(url, fetcher);
                await chargeFn('b2b-signals', 1);
                return jsonResult(result as unknown as Record<string, unknown>);
            } catch (error) {
                return errorResult(error instanceof Error ? error.message : String(error));
            }
        },
    );

    server.registerTool(
        'compare_competitors',
        {
            description:
                'Audits and ranks 2-10 public domains side-by-side by AI readiness score, llms.txt adoption, and shared tech stack. Charged only if at least 1 domain succeeds.',
            inputSchema: {
                urls: z
                    .array(z.string().url())
                    .min(2)
                    .max(10)
                    .describe('Array of 2 to 10 public HTTP/HTTPS URLs to compare'),
            },
        },
        async ({ urls }) => {
            try {
                const result = await compareCompetitors(urls, fetcher);
                if (result.successfulDomains === 0) {
                    return errorResult('All target URLs failed to fetch.');
                }
                await chargeFn('competitor-compare', 1);
                return jsonResult(result as unknown as Record<string, unknown>);
            } catch (error) {
                return errorResult(error instanceof Error ? error.message : String(error));
            }
        },
    );

    return server;
}

export function createExpressApp(deps: McpServerDeps = {}): Express {
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use(
        cors({
            origin: '*',
            exposedHeaders: ['Mcp-Session-Id'],
        }),
    );

    app.get('/', (req: Request, res: Response) => {
        if (req.headers['x-apify-container-server-readiness-probe']) {
            res.status(200).send('ok\n');
            return;
        }
        res.status(200).json({
            name: 'ai-site-intel-mcp',
            version: '1.0.0',
            status: 'ok',
            mcpPath: '/mcp',
            tools: TOOL_NAMES,
        });
    });

    app.post('/mcp', async (req: Request, res: Response) => {
        const server = createMcpServer(deps);
        try {
            const transport = new StreamableHTTPServerTransport({
                sessionIdGenerator: undefined,
            });
            await server.connect(transport);
            await transport.handleRequest(req, res, req.body);
            res.on('close', () => {
                transport.close().catch(() => undefined);
                server.close().catch(() => undefined);
            });
        } catch (error) {
            if (!res.headersSent) {
                res.status(500).json({
                    jsonrpc: '2.0',
                    error: {
                        code: -32603,
                        message: error instanceof Error ? error.message : 'Internal server error',
                    },
                    id: null,
                });
            }
        }
    });

    app.get('/mcp', (_req: Request, res: Response) => {
        res.status(405).json({
            jsonrpc: '2.0',
            error: {
                code: -32000,
                message: 'Method not allowed. Use POST /mcp.',
            },
            id: null,
        });
    });

    app.delete('/mcp', (_req: Request, res: Response) => {
        res.status(405).json({
            jsonrpc: '2.0',
            error: {
                code: -32000,
                message: 'Method not allowed. Stateless transport does not support session DELETE.',
            },
            id: null,
        });
    });

    return app;
}
