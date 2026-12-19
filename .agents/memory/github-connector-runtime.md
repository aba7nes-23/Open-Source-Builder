---
name: GitHub connector runtime
description: Runtime behavior for reaching the configured GitHub connection from the API service.
---

Use the workspace-scoped Replit Connectors client from the API service. In this environment, the newer app-scoped client returned no GitHub connections, while the workspace-scoped client found the configured connection and successfully called the GitHub API.

**Why:** The two connector clients expose different connection scopes in this runtime, and the working scope was confirmed through the live API service.

**How to apply:** When changing GitHub build integration code or runtime tooling, verify connection listing from the running API service before changing connection settings or credentials. Do not assume an Agent-side integration callback is available inside the app process.
