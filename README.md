# AI Website Intelligence, `llms.txt` Auditor & B2B Signals (MCP + Batch)

Lightweight **HTTP + Cheerio** Apify Actor and **Model Context Protocol (MCP)** Server built for AI agents (**Claude Desktop**, **Cursor**, **n8n**, **Make.com**) and B2B growth / **AI SEO (GEO)** teams. No heavy headless browser overhead—fast execution (~3s per site) and predictable **Pay-Per-Event (PPE)** pricing.

## Why Choose This Actor?

- **Zero-Charge-on-Error Guarantee**: No `actor-start` fee. Billing events fire *only after* valid public data is successfully parsed. Blocked, unreachable, or invalid URLs are never billed.
- **Complete AI-Readiness (`GEO` / `llms.txt`) Audit**: Checks `/llms.txt`, `robots.txt` AI crawler policies (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, `CCBot`), `sitemap.xml`, `JSON-LD`, canonical/OpenGraph tags, and returns a `0–100` score with prioritized fixes.
- **Token-Efficient RAG Markdown**: Strips scripts, styles, nav/footer boilerplate and returns clean Markdown alongside `wordCount` and `estimatedTokens`.
- **Dual Mode (Standby MCP Server + Batch Actor)**: Connect live over `/mcp` or process up to 25 URLs per batch run.
- **Built-in SSRF Protection**: Rejects `localhost`, `.local`, `.internal`, private IPv4/IPv6 ranges, cloud metadata endpoints (`169.254.169.254`), and embedded URL credentials. Strictly capped at `10s` timeout and `2MB` payload.

## Available MCP Tools & Pricing (Pay-Per-Event)

| Tool / Event | Price (USD) | Per 1,000 Calls | What It Returns |
| :--- | :---: | :---: | :--- |
| `audit_ai_readiness` (`site-audit`) | `$0.01` | `$10.00` | Score `0–100`, `llms.txt` status, `robots.txt` AI crawler rules, `sitemap.xml`, `JSON-LD` count, SEO tags, and prioritized recommendations. |
| `extract_clean_markdown` (`markdown-extract`) | `$0.005` | `$5.00` | Clean, boilerplate-stripped Markdown ready for LLM/RAG prompts, plus `wordCount` and `estimatedTokens`. |
| `extract_b2b_signals` (`b2b-signals`) | `$0.015` | `$15.00` | 20+ public tech-stack fingerprints, `pricingUrl`, `docsUrl`, `careersUrl`, `blogUrl`, social links, and public `mailto:` emails. |
| `compare_competitors` (`competitor-compare`) | `$0.03` | `$30.00` | Audits and ranks 2–10 domains side-by-side by AI-readiness score, `llms.txt` adoption, and shared tech stack. |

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

## Connect via MCP (Streamable HTTP)

### Claude Desktop / Cursor
Point your MCP client to your Apify Standby URL at `/mcp`:

```json
{
  "mcpServers": {
    "ai-site-intel": {
      "url": "https://<your-actor-standby-url>/mcp"
    }
  }
}
```

### n8n / Make.com
- Use the **HTTP Request** node (`POST https://api.apify.com/v2/acts/maroon_jumpstart~apify-mcp-site-intel/run-sync-get-dataset-items?token=<APIFY_TOKEN>`) with the JSON body `{ "urls": ["{{ $json.website }}"], "mode": "audit" }`.
- Or connect n8n's **MCP Client Tool** node directly to `https://<your-actor-standby-url>/mcp`.

## FAQ

### What is `llms.txt` and why does it matter for AI SEO (GEO)?
`llms.txt` is a lightweight Markdown index at `/llms.txt` that helps LLMs (ChatGPT, Claude, Perplexity) discover a site's core documentation, pricing, and pages without wasting context tokens on navigation boilerplate.

### How does the RAG Markdown scraper save token costs?
Stripping `<nav>`, `<footer>`, `<script>`, `<style>`, and duplicated markup before sending pages to an LLM typically cuts input tokens dramatically. Every extraction returns exact `wordCount` and `estimatedTokens`.

### Will I be charged if a target site blocks requests or returns 404/500?
No. There is no `actor-start` fee and billing fires only *after* parsing succeeds.

## Compliance & Boundaries

Only fetches publicly accessible HTTP/HTTPS pages. Does not bypass authentication, paywalls, or CAPTCHAs.

## Related Tools

- [B2B Contact Scraper, Email Extractor & MX/SPF/DMARC Enricher (MCP)](https://apify.com/maroon_jumpstart/apify-b2b-contact-enricher?fpr=x69q1l) — Multi-page contact extraction, live email deliverability DNS checks, and 30+ tech/ad-pixel signals.
- [Free AI API Cost & Automation ROI Calculator](https://giangj.github.io/ai-stack-calc-web/) — Compare OpenAI, Claude, Gemini, DeepSeek, Groq, n8n, Make, Zapier, and Micro-SaaS MoR fees.
- Monetization & Strategy Lab: [giangj/revenue-engine-lab](https://github.com/giangj/revenue-engine-lab)

## License

[MIT](./LICENSE) © 2026 `giangj`
