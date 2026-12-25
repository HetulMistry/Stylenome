# Hybrid crawling

Use Cheerio for static parsing and Playwright for fixture rendering. Add Crawlee’s crawl scheduling and discovery once external targets can be fetched under a hardened network policy.

Local mode now schedules its own bounded website crawl from robots.txt, sitemaps and same-site links, without Crawlee. It follows the group of `robots.txt` rules that fits its name best, and falls back to the rules for every crawler. When `robots.txt` cannot be reached or answers with a server error, only the submitted page is read. Compressed sitemaps are skipped. Page scripts run for that crawl, behind the controls described in [SECURITY.md](../../SECURITY.md).
