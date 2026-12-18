# GitHub Actions Data Pipeline with WeChat CloudBase Backend

We split the system into a scheduled GitHub Actions pipeline (fetching GitHub Trending, repository metadata, README excerpts, and generating Chinese **Brief** records) that writes into WeChat CloudBase, while the Mini Program reads rankings and persists **Reader** state directly via `wx.cloud`. This avoids both WeChat's ICP-filed HTTPS domain requirement for `wx.request` and the unreliable connectivity from mainland China cloud nodes to `github.com`.

## Considered Options

- **Self-hosted backend server + custom HTTPS domain**: full database and runtime control, but requires an ICP-filed domain, server maintenance, and overseas proxy/scraping infrastructure.
- **WeChat CloudRun (custom container + SQL DB) + GitHub Actions**: avoids ICP domain filing and provides relational SQL, but adds container operations, cold-start tuning, and higher baseline cost for a solo project.
- **Scraping directly inside CloudBase cloud functions**: simpler single-platform topology, but mainland China egress to `github.com` is slow and flaky.

## Consequences

- Data collection and **Brief** generation run on GitHub's network every 2 hours with zero server upkeep.
- The pipeline writes directly via CloudBase Admin SDK using GitHub Secrets; ranking collections are public-read / admin-write while **Reader** collections are isolated per `_openid`, avoiding any public write endpoint.
- The Mini Program communicates strictly over `wx.cloud`, requiring no custom domain or ICP filing.
- Data modeling and indexing must be designed around CloudBase's data layer and quota limits.
