// Server-only access to this app's Cloudflare bindings. Each is present ONLY if
// opted into via app.manifest.json (D1 `DB`, R2 `STORAGE`, KV `KV`, and the
// container `CONTAINER`) — so the accessors are optional; guard before use.
// `cloudflare:workers` is the Workers-runtime module that exposes the Worker
// env (bindings) — usable inside any server-side code (server functions,
// server routes). It is NOT bundled; the runtime provides it.
import { env } from "cloudflare:workers";
// Import the binding types directly — NOT via the global tsconfig `types` list,
// which would clobber the DOM globals the client/SSR React code relies on.
import type {
  D1Database,
  DurableObjectNamespace,
  KVNamespace,
  R2Bucket,
} from "@cloudflare/workers-types";

type AppEnv = {
  DB?: D1Database;
  STORAGE?: R2Bucket;
  KV?: KVNamespace;
  // The container's Durable Object — present only when "container" is set in
  // the manifest. Reach an instance with env.CONTAINER.getByName(id), then
  // .fetch(). See skills/containers.md.
  CONTAINER?: DurableObjectNamespace;
  HF_ENV?: string;
  APP_ENV?: string;
  APP_SLUG?: string;
  LOCAL_DEMO_WRITES?: string;
  // Email address allowed to bootstrap the first preview Admin account.
  PORTAL_ADMIN_EMAIL?: string;
  PORTAL_ADMIN_BOOTSTRAP_SECRET?: string;
  // Set only as a Cloudflare Worker secret in the preview environment.
  OPENAI_API_KEY?: string;
  // Optional OpenAI-compatible FreeLLMAPI gateway; keep both values as Worker secrets/vars.
  FREELLM_API_BASE_URL?: string;
  FREELLM_API_KEY?: string;
};

export function bindings(): AppEnv {
  return env as unknown as AppEnv;
}
