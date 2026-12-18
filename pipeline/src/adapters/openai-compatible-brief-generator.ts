import { validateBriefPayload } from "../brief-validator.js";
import type {
  BriefGenerationInput,
  BriefGenerator,
  GeneratedBriefPayload,
} from "../ports.js";

export interface OpenAiCompatibleBriefOptions {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly timeoutMs?: number;
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

const SYSTEM_PROMPT = [
  "你是一名严谨的中文开源技术编辑。",
  "请根据给定的 GitHub 仓库信息与 README 节选，输出严格 JSON 对象，禁止包含任何额外解释文字或 Markdown。",
  "JSON 必须包含以下 4 个字段：",
  '- "oneLinePositioning": string，20-45 字的中文一句话定位，说清这个仓库解决什么问题；',
  '- "coreHighlights": string[]，2-4 条简洁中文核心亮点；',
  '- "typicalUseCases": string[]，1-3 条典型适用场景；',
  '- "technologyTags": string[]，2-5 个简短技术栈或领域标签。',
].join("\n");

function buildUserPrompt(input: BriefGenerationInput): string {
  const lines = [
    `Repository: ${input.slug}`,
    `Primary Language: ${input.primaryLanguage ?? "Unknown"}`,
    `Topics: ${input.topics.length > 0 ? input.topics.join(", ") : "None"}`,
    `Description: ${input.description ?? "None"}`,
  ];

  if (input.readmeExcerpt) {
    lines.push("", "README Excerpt:", input.readmeExcerpt);
  }

  return lines.join("\n");
}

function stripJsonCodeFence(content: string): string {
  const trimmed = content.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

function buildChatCompletionsEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

export function createOpenAiCompatibleBriefGenerator(
  options: OpenAiCompatibleBriefOptions,
): BriefGenerator {
  const endpoint = buildChatCompletionsEndpoint(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? 25_000;

  return {
    async generateBrief(
      input: BriefGenerationInput,
    ): Promise<GeneratedBriefPayload> {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${options.apiKey}`,
        },
        body: JSON.stringify({
          model: options.model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: buildUserPrompt(input) },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        throw new Error(
          `Brief generator HTTP ${response.status} for ${input.slug}`,
        );
      }

      const body = (await response.json()) as ChatCompletionResponse;
      const rawContent = body.choices?.[0]?.message?.content;
      if (!rawContent || typeof rawContent !== "string") {
        throw new Error(
          `Brief generator returned empty content for ${input.slug}`,
        );
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(stripJsonCodeFence(rawContent));
      } catch {
        throw new Error(
          `Brief generator returned invalid JSON for ${input.slug}`,
        );
      }

      return validateBriefPayload(parsedJson);
    },
  };
}
