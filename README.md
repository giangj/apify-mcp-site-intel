# AI Website Intelligence, `llms.txt` Auditor & B2B Signals (MCP + Batch)

Lightweight **HTTP + Cheerio** Apify Actor and **Model Context Protocol (MCP)** Server built for AI agents (Claude, Cursor, n8n, Make) and B2B growth teams. No heavy headless browser overhead—fast execution and predictable **Pay-Per-Event (PPE)** pricing.

## Why Choose This Actor?

- **Zero-Charge-on-Error Guarantee**: Billing events only fire *after* valid public data is successfully parsed. Blocked, unreachable, or invalid URLs are never billed.
- **Dual Mode**: Runs as a **Standby MCP Server (`/mcp`)** for real-time agent tool calls or as a standard **Batch Apify Actor** for list processing.
- **Built-in SSRF Protection**: Rejects `localhost`, private IPv4/IPv6 ranges, cloud metadata endpoints (`169.254.169.254`), and non-HTTP protocols. Strictly limited to `10s` timeout and `2MB` payload size.

## Available MCP Tools & Pricing (Pay-Per-Event)

| Tool / Event | Price (USD) | What It Returns |
| :--- | :---: | :--- |
| `audit_ai_readiness` (`site-audit`) | `$0.01` | Score `0–100`, `llms.txt` status, `robots.txt` AI crawler rules (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, `CCBot`), `sitemap.xml`, `JSON-LD` count, SEO tags, and prioritized recommendations. |
| `extract_clean_markdown` (`markdown-extract`) | `$0.005` | Clean, boilerplate-stripped Markdown ready for LLM prompts, plus `wordCount` and `estimatedTokens`. |
| `extract_b2b_signals` (`b2b-signals`) | `$0.015` | 20+ public tech-stack fingerprints, `pricingUrl`, `docsUrl`, `careersUrl`, `blogUrl`, social links (GitHub, LinkedIn, X, YouTube), and public `mailto:`/contact emails. |
| `compare_competitors` (`competitor-compare`) | `$0.03` | Audits and ranks 2–10 domains side-by-side by AI-readiness score, `llms.txt` adoption, and shared tech stack. |

## Batch Actor Input Example

```json
{
  "urls": ["https://apify.com", "https://example.com"],
  "mode": "full",
  "maxChars": 12000
}
```

## Connect via MCP (Streamable HTTP)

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

## Compliance & Boundaries

Only fetches publicly accessible HTTP/HTTPS pages. Does not bypass authentication, paywalls, or CAPTCHAs.

## Monetization Research & Pricing Model

Pricing and niche positioning are tracked in the separate strategy lab repository: [giangj/revenue-engine-lab](https://github.com/giangj/revenue-engine-lab).

## License

[MIT](./LICENSE) © 2026 `giangj`
