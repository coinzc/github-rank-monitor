export interface Env {
  readonly GITHUB_TOKEN?: string;
  readonly GITHUB_OWNER?: string;
  readonly GITHUB_REPO?: string;
  readonly GITHUB_WORKFLOW_ID?: string;
  readonly GITHUB_REF?: string;
}

export interface ScheduledController {
  readonly scheduledTime?: number;
  readonly cron?: string;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export interface DispatchResult {
  readonly endpoint: string;
  readonly ref: string;
  readonly attempts: number;
  readonly status: number;
}

export interface TriggerDeps {
  readonly fetchImpl?: typeof fetch;
  readonly sleepImpl?: (ms: number) => Promise<void>;
  readonly maxAttempts?: number;
  readonly timeoutMs?: number;
  readonly retryBaseDelayMs?: number;
}

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_BASE_DELAY_MS = 1_000;
const GITHUB_API_VERSION = "2022-11-28";
const USER_AGENT = "github-rank-monitor-scheduler";

function requireConfig(value: string | undefined, name: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new Error(`Missing required Worker configuration: ${name}`);
  }
  return trimmed;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function buildDispatchEndpoint(env: Pick<
  Env,
  "GITHUB_OWNER" | "GITHUB_REPO" | "GITHUB_WORKFLOW_ID"
>): string {
  const owner = encodeURIComponent(requireConfig(env.GITHUB_OWNER, "GITHUB_OWNER"));
  const repo = encodeURIComponent(requireConfig(env.GITHUB_REPO, "GITHUB_REPO"));
  const workflowId = encodeURIComponent(
    requireConfig(env.GITHUB_WORKFLOW_ID, "GITHUB_WORKFLOW_ID"),
  );
  return `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflowId}/dispatches`;
}

export async function triggerSyncWorkflow(
  env: Env,
  deps: TriggerDeps = {},
): Promise<DispatchResult> {
  const token = requireConfig(env.GITHUB_TOKEN, "GITHUB_TOKEN");
  const ref = requireConfig(env.GITHUB_REF, "GITHUB_REF");
  const endpoint = buildDispatchEndpoint(env);

  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleepImpl = deps.sleepImpl ?? defaultSleep;
  const maxAttempts = Math.max(1, deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const timeoutMs = Math.max(1_000, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const retryBaseDelayMs = Math.max(
    0,
    deps.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS,
  );

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": GITHUB_API_VERSION,
          "User-Agent": USER_AGENT,
        },
        body: JSON.stringify({ ref }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        return {
          endpoint,
          ref,
          attempts: attempt,
          status: response.status,
        };
      }

      const bodySnippet = (await response.text().catch(() => ""))
        .trim()
        .slice(0, 300);
      const message = bodySnippet
        ? `GitHub workflow_dispatch failed (HTTP ${response.status}): ${bodySnippet}`
        : `GitHub workflow_dispatch failed (HTTP ${response.status})`;

      if (!isRetryableStatus(response.status) || attempt === maxAttempts) {
        throw new Error(message);
      }

      lastError = new Error(message);
    } catch (error) {
      const normalized =
        error instanceof Error ? error : new Error(String(error));

      if (
        normalized.message.startsWith("GitHub workflow_dispatch failed (HTTP 4") &&
        !normalized.message.startsWith("GitHub workflow_dispatch failed (HTTP 429)")
      ) {
        throw normalized;
      }

      lastError = normalized;
      if (attempt === maxAttempts) {
        throw normalized;
      }
    }

    const delayMs = retryBaseDelayMs * 2 ** (attempt - 1);
    if (delayMs > 0) {
      await sleepImpl(delayMs);
    }
  }

  throw lastError ?? new Error("GitHub workflow_dispatch failed unexpectedly");
}

export default {
  async scheduled(
    controller: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    const result = await triggerSyncWorkflow(env);
    console.log(
      `Dispatched ${result.endpoint} (ref=${result.ref}, cron=${controller.cron ?? "manual"}, status=${result.status}, attempts=${result.attempts})`,
    );
  },

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({
        ok: true,
        service: "github-rank-monitor-scheduler",
      });
    }

    return Response.json({ ok: false, error: "Not Found" }, { status: 404 });
  },
};
