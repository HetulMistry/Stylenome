# PostgreSQL job infrastructure

Use Drizzle for domain data and pg-boss for queue delivery, with a single transaction for scan creation and enqueue. Use advisory locks and atomic database writes to handle retries.
