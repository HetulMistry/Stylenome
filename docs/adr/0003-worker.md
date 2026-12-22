# Modular monolith and isolated worker

Run Fastify separately from browser jobs. Share contracts and engine packages through workspace imports. The queue boundary supports worker scaling independently of the API.

A job gets three attempts. When the worker crashes or times out on all of them, the job moves to a dead-letter queue, and the worker then marks its scan as failed.
