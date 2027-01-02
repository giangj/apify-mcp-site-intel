import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Actor, log } from 'apify';
import {
    auditAiReadiness,
    extractB2bSignals,
    extractCleanMarkdown,
} from './analyzer.js';
import { chargeEventSafe } from './billing.js';
import { createExpressApp, createMcpServer } from './mcpServer.js';

interface BatchActorInput {
    urls?: string[];
    mode?: 'full' | 'audit' | 'markdown' | 'signals';
    maxChars?: number;
}

const useStdio =
    process.argv.includes('--stdio') ||
    process.env.MCP_TRANSPORT === 'stdio' ||
    (!process.env.APIFY_IS_AT_HOME &&
        !process.env.APIFY_TOKEN &&
        process.env.APIFY_META_ORIGIN !== 'STANDBY' &&
        process.env.MCP_SERVER_MODE !== '1' &&
        !process.stdin.isTTY &&
        !process.env.APIFY_LOCAL_STORAGE_DIR);

if (useStdio) {
    const mcpServer = createMcpServer();
    const transport = new StdioServerTransport();
    await mcpServer.connect(transport);
} else {
await Actor.init();

const isStandby =
    process.env.APIFY_META_ORIGIN === 'STANDBY' || process.env.MCP_SERVER_MODE === '1';

if (isStandby) {
    const app = createExpressApp();
    const port = process.env.APIFY_CONTAINER_PORT
        ? Number.parseInt(process.env.APIFY_CONTAINER_PORT, 10)
        : 3000;

    const server = app.listen(port, () => {
        log.info(`ai-site-intel-mcp Standby MCP Server listening on port ${port} (/mcp)`);
    });

    const shutdown = async () => {
        log.info('Shutting down Standby MCP Server...');
        server.close(() => {
            process.exit(0);
        });
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
} else {
    const input = (await Actor.getInput<BatchActorInput>()) ?? {};
    const urls = Array.from(
        new Set((input.urls ?? ['https://apify.com']).map((u) => u.trim()).filter(Boolean)),
    ).slice(0, 25);
    const mode = input.mode ?? 'full';
    const maxChars = Math.min(50_000, Math.max(500, input.maxChars ?? 12_000));

    log.info(`Starting batch analysis for ${urls.length} URL(s) in mode="${mode}"`);

    for (const url of urls) {
        try {
            const record: Record<string, unknown> = { url, mode, error: null };

            if (mode === 'full' || mode === 'audit') {
                const audit = await auditAiReadiness(url);
                await chargeEventSafe('site-audit', 1);
                Object.assign(record, audit);
            }

            if (mode === 'full' || mode === 'markdown') {
                const md = await extractCleanMarkdown(url, maxChars);
                await chargeEventSafe('markdown-extract', 1);
                record.markdown = md.markdown;
                record.wordCount = md.wordCount;
                record.estimatedTokens = md.estimatedTokens;
                record.truncated = md.truncated;
            }

            if (mode === 'full' || mode === 'signals') {
                const signals = await extractB2bSignals(url);
                await chargeEventSafe('b2b-signals', 1);
                record.techStack = signals.techStack;
                record.pricingUrl = signals.pricingUrl;
                record.docsUrl = signals.docsUrl;
                record.careersUrl = signals.careersUrl;
                record.blogUrl = signals.blogUrl;
                record.socialLinks = signals.socialLinks;
                record.publicEmails = signals.publicEmails;
            }

            await Actor.pushData(record);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            log.warning(`Failed URL (not charged): ${url} -> ${message}`);
            await Actor.pushData({ url, mode, error: message });
        }
    }

    await Actor.exit();
}
}
