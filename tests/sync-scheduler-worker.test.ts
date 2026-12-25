import { describe, expect, test, vi } from "vitest";
import worker, {
  buildDispatchEndpoint,
  triggerSyncWorkflow,
  type Env,
} from "../workers/sync-scheduler/src/index";

const BASE_ENV: Env = {
  GITHUB_TOKEN: "github_pat_test_token",
  GITHUB_OWNER: "coinzc",
  GITHUB_REPO: "github-rank-monitor",
  GITHUB_WORKFLOW_ID: "sync-boards.yml",
  GITHUB_REF: "main",
};

describe("Cloudflare Workers sync scheduler", () => {
  test("builds the GitHub workflow_dispatch endpoint with URL-encoded segments", () => {
    expect(buildDispatchEndpoint(BASE_ENV)).toBe(
      "https://api.github.com/repos/coinzc/github-rank-monitor/actions/workflows/sync-boards.yml/dispatches",
    );
  });

  test("dispatches workflow_dispatch with expected GitHub REST headers and ref payload", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 204 }),
    );
    const sleepMock = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue();

    const result = await triggerSyncWorkflow(BASE_ENV, {
      fetchImpl: fetchMock,
      sleepImpl: sleepMock,
    });

    expect(result).toEqual({
      endpoint:
        "https://api.github.com/repos/coinzc/github-rank-monitor/actions/workflows/sync-boards.yml/dispatches",
      ref: "main",
      attempts: 1,
      status: 204,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleepMock).not.toHaveBeenCalled();

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(result.endpoint);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ ref: "main" }));
    expect(init?.headers).toEqual({
      Authorization: "Bearer github_pat_test_token",
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "github-rank-monitor-scheduler",
    });
  });

  test("retries transient HTTP 5xx / 429 / network errors with exponential backoff and succeeds", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("transient network error"))
      .mockResolvedValueOnce(new Response("upstream unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const sleepMock = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue();

    const result = await triggerSyncWorkflow(BASE_ENV, {
      fetchImpl: fetchMock,
      sleepImpl: sleepMock,
      retryBaseDelayMs: 500,
    });

    expect(result.attempts).toBe(3);
    expect(result.status).toBe(204);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleepMock.mock.calls).toEqual([[500], [1000]]);
  });

  test("fails fast without retrying on non-retryable HTTP 401/403/404 errors", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Resource not accessible by personal access token", {
        status: 403,
      }),
    );
    const sleepMock = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue();

    await expect(
      triggerSyncWorkflow(BASE_ENV, {
        fetchImpl: fetchMock,
        sleepImpl: sleepMock,
      }),
    ).rejects.toThrow(/HTTP 403/);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleepMock).not.toHaveBeenCalled();
  });

  test("throws immediately when required configuration is missing", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    await expect(
      triggerSyncWorkflow(
        { ...BASE_ENV, GITHUB_TOKEN: "   " },
        { fetchImpl: fetchMock },
      ),
    ).rejects.toThrow(/GITHUB_TOKEN/);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("exposes read-only /health endpoint and rejects other HTTP paths", async () => {
    const healthRes = await worker.fetch(
      new Request("https://scheduler.example.workers.dev/health"),
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({
      ok: true,
      service: "github-rank-monitor-scheduler",
    });

    const postRes = await worker.fetch(
      new Request("https://scheduler.example.workers.dev/trigger", {
        method: "POST",
      }),
    );
    expect(postRes.status).toBe(404);
  });
});
