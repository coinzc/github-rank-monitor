# CloudBase NoSQL with Pre-Aggregated Board Read Model

We store ranking data and **Reader** state in CloudBase's built-in document database (NoSQL) rather than CloudBase MySQL, and materialize a pre-aggregated latest-board read document (`board_latest`) alongside historical **Snapshot** records. Because CloudBase NoSQL does not support SQL joins and bills/throttles per read operation, pre-aggregating each **Board**'s latest **Rank Entry** list (with embedded **Brief** summaries and repository stats) allows the Mini Program homepage to render in a single database read.

## Considered Options

- **Normalized NoSQL collections joined at read time**: cleaner write path, but requires multiple client queries or a cloud-function fan-out on every homepage load, increasing latency and read quota consumption.
- **CloudBase MySQL with cloud-function API layer**: flexible relational queries, but carries higher baseline cost and extra backend glue for a solo developer.

## Consequences

- The GitHub Actions pipeline is responsible for atomically refreshing `board_latest` and maintaining the 7-day fine-grained / permanent daily-archive retention boundary.
- Repository metadata and **Brief** updates must propagate into `board_latest` on the next pipeline refresh cycle.
