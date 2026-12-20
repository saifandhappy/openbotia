import { cp } from "node:fs/promises";

// Standalone output includes the server but leaves static assets for a CDN.
await cp(".next/static", ".next/standalone/apps/web/.next/static", { recursive: true });
