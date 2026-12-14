# Hybrid crawling

Use Cheerio for static parsing and Playwright for fixture rendering. Add Crawlee’s crawl scheduling and discovery once external targets can be fetched under a hardened network policy.

Local mode now schedules its own bounded website crawl from robots.txt, sitemaps and same-site links, without Crawlee. Page scripts run for that crawl, behind the controls described in [SECURITY.md](../../SECURITY.md).
