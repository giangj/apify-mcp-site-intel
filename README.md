# AI Website Intelligence, `llms.txt` Auditor & RAG Markdown Extractor (MCP + Batch)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-giangj-apify-mcp-site-intel-1d31f4a5/badge.svg)](https://www.tensorblock.co/mcp/servers/github-giangj-apify-mcp-site-intel-1d31f4a5)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/giangj/apify-mcp-site-intel)
[![giangj/apify-mcp-site-intel MCP server](https://glama.ai/mcp/servers/giangj/apify-mcp-site-intel/badges/score.svg)](https://glama.ai/mcp/servers/giangj/apify-mcp-site-intel)

Lightweight **HTTP + Cheerio** Apify Actor and **Model Context Protocol (MCP)** Server built for **AI agents** (**Claude Desktop**, **Cursor**, **n8n**, **Make.com**), **RAG pipelines**, and **AI SEO (GEO)** teams. Fast execution (~3s per site), zero headless browser overhead, and transparent **Pay-Per-Event (PPE)** billing.

- **Zero-Charge-on-Error:** No `actor-start` fee. Billing fires *only* after public data is parsed successfully.
- **Standby MCP Server (`/mcp`):** 4 ready-to-use MCP tools for live AI agents.
- **Built-in SSRF Protection:** Blocks `localhost`, `.local`, `.internal`, private IPs, and cloud metadata endpoints (`169.254.169.254`).

---

## Top Use Cases

- **AI SEO / GEO Readiness Audits:** Check `/llms.txt`, `robots.txt` policies for `GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, and `CCBot`, plus `sitemap.xml`, `JSON-LD`, canonical, and OpenGraph tags (`0–100` score).
- **Token-Efficient RAG Scraping:** Strip `<script>`, `<style>`, `<nav>`, and `<footer>` boilerplate into clean Markdown with exact `wordCount` and `estimatedTokens` before hitting LLM APIs.
- **Competitor AI-Readiness Benchmarks:** Score and compare 2–10 competing domains side-by-side for `llms.txt` adoption and overlapping tech stack.
- **B2B Tech-Stack & Key Page Signals:** Extract 20+ public tech fingerprints alongside `pricingUrl`, `docsUrl`, `careersUrl`, `blogUrl`, social links, and public `mailto:` emails.

---

## Pricing & Cost Comparison (Pay-Per-Event)

| Tool / Event | Price (USD) | Per 1,000 Calls | Typical Browser/SaaS Equivalent |
| :--- | :---: | :---: | :---: |
| `extract_clean_markdown` (`markdown-extract`) | `$0.005` | **$5.00** | $15 – $40+ / 1k pages |
| `audit_ai_readiness` (`site-audit`) | `$0.01` | **$10.00** | $25 – $60+ / 1k audits |
| `extract_b2b_signals` (`b2b-signals`) | `$0.015` | **$15.00** | $35 – $90+ / 1k domains |
| `compare_competitors` (`competitor-compare`) | `$0.03` | **$30.00** | Manual / multi-tool workflow |

Model your monthly extraction budget at [Scraping & MCP Cost Benchmark](https://giangj.github.io/ai-stack-calc-web/?tab=scraping&wl=site-audit&rec=10000).

---

## Batch Actor Input Example

```json
{
  "urls": ["https://apify.com", "https://example.com"],
  "mode": "full",
  "maxChars": 12000
}
```

## Verified Live Output Sample (`https://apify.com/`)

```json
{
  "url": "https://apify.com/",
  "mode": "full",
  "aiReadinessScore": 95,
  "hasLlmsTxt": true,
  "hasSitemapXml": true,
  "jsonLdCount": 3,
  "techStack": ["Next.js", "React", "Google Tag Manager", "Intercom"],
  "wordCount": 1860,
  "estimatedTokens": 3004,
  "error": null
}
```

---

## Quick Start Integrations

### cURL (Synchronous Apify API)

```bash
curl -X POST "https://api.apify.com/v2/acts/maroon_jumpstart~apify-mcp-site-intel/run-sync-get-dataset-items?token=$APIFY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "urls": ["https://apify.com"],
    "mode": "full",
    "maxChars": 12000
  }'
```

### Node.js (`apify-client`)

```javascript
import { ApifyClient } from 'apify-client';

const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
const run = await client.actor('maroon_jumpstart/apify-mcp-site-intel').call({
    urls: ['https://apify.com'],
    mode: 'full',
    maxChars: 12000,
});

const { items } = await client.dataset(run.defaultDatasetId).listItems();
console.log(items);
```

### Python (`apify-client`)

```python
import os
from apify_client import ApifyClient

client = ApifyClient(os.environ["APIFY_TOKEN"])
run = client.actor("maroon_jumpstart/apify-mcp-site-intel").call(run_input={
    "urls": ["https://apify.com"],
    "mode": "audit",
})

for item in client.dataset(run["defaultDatasetId"]).iterate_items():
    print(item["url"], item["aiReadinessScore"], item["hasLlmsTxt"])
```

### MCP Server (Claude Desktop, Cursor, n8n)

```json
{
  "mcpServers": {
    "ai-site-intel": {
      "url": "https://<your-actor-standby-url>/mcp"
    }
  }
}
```

For **n8n**, connect the **MCP Client Tool** node directly to `https://<your-actor-standby-url>/mcp`, or call the synchronous HTTP endpoint above from an **HTTP Request** node.

---

## FAQ

### What is `llms.txt` and why does it matter for AI SEO (GEO)?
`llms.txt` is a concise Markdown index at `/llms.txt` that guides LLMs (ChatGPT, Claude, Perplexity) straight to your docs, pricing, and key pages instead of burning context tokens on navigation markup.

### How does RAG Markdown extraction reduce LLM costs?
Removing `<nav>`, `<footer>`, `<script>`, and `<style>` tags trims noisy boilerplate before embedding or prompting. Every record returns `wordCount` and `estimatedTokens` so you can track cost accurately.

### Will I be charged if a target site returns 404/500 or blocks requests?
No. There is **no `actor-start` fee** and billing fires only *after* parsing succeeds.

### What modes are supported?
Choose `full` (audit + Markdown + B2B signals), `audit` (AI-readiness score only), `markdown` (RAG Markdown only), or `signals` (tech stack & B2B links only).

### Does this Actor bypass logins or CAPTCHAs?
No. It fetches strictly public HTTP/HTTPS pages with a `10s` timeout and `2MB` payload cap.

---

## Full HTTP + MCP Actor Suite

| Actor | Best For | Starting Price |
| :--- | :--- | :---: |
| **[B2B Contact Scraper & MX/SPF/DMARC Enricher (MCP)](https://apify.com/maroon_jumpstart/apify-b2b-contact-enricher?fpr=x69q1l)** | Emails, phones, socials, 30+ tech/ad pixels & live DNS checks | `$8 / 1,000` |
| **[Shopify & WooCommerce Product & Pricing Scraper (MCP)](https://apify.com/maroon_jumpstart/apify-shopify-woo-scraper?fpr=x69q1l)** | Prices, discounts, SKU, variants & stock status | `$1 / 1,000` |
| **[Greenhouse, Lever & Ashby ATS Jobs Scraper (MCP)](https://apify.com/maroon_jumpstart/apify-ats-jobs-scraper?fpr=x69q1l)** | Open roles, remote flags, departments & salary ranges | `$2 / 1,000` |
| **[Bulk URL Status, SSL/TLS & Broken Link Checker (MCP)](https://apify.com/maroon_jumpstart/apify-ssl-broken-link-auditor?fpr=x69q1l)** | Status codes, redirects, TTFB, TLS expiry & broken links | `$3 / 1,000` |

- Free FinOps Tool: [AI API Cost & Automation ROI Calculator](https://giangj.github.io/ai-stack-calc-web/)
- Strategy Lab: [giangj/revenue-engine-lab](https://github.com/giangj/revenue-engine-lab)

## Try it on Glama

View this server's listing on [Glama](https://glama.ai/mcp/servers/giangj/apify-mcp-site-intel) to:

- browse the server's tools and check its quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

## License

[MIT](./LICENSE) © 2026 `giangj`
