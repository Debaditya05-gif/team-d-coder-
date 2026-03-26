import { generateWithGemini } from "./gemini";

type ChatRole = "user" | "assistant";

type ChatMessage = {
  role: ChatRole;
  content: string;
};

type GenerateWithFailoverInput = {
  model: string;
  username: string;
  history: ChatMessage[];
};

type ProviderResult = {
  text: string;
  provider: "gemini" | "anthropic" | "openai" | "groq" | "perplexity";
  model: string;
};

const DEFAULT_SYSTEM_PROMPT =
  "You are Synapse AI, a concise coding assistant. Give actionable, implementation-focused responses.";

function getEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) {
      return value;
    }
  }
  return undefined;
}

function normalizeModelHint(input: string): string {
  return (input || "").trim().toLowerCase();
}

function toOpenAIMessages(username: string, history: ChatMessage[]) {
  return [
    {
      role: "system",
      content: `${DEFAULT_SYSTEM_PROMPT} You are helping ${username} build web apps.`,
    },
    ...history
      .filter((entry) => entry.content.trim().length > 0)
      .slice(-12)
      .map((entry) => ({
        role: entry.role === "assistant" ? "assistant" : "user",
        content: entry.content,
      })),
  ];
}

async function tryAnthropic(username: string, history: ChatMessage[]): Promise<ProviderResult> {
  const apiKey = getEnv("ANTHROPIC_API_KEY", "CLAUDE_API_KEY");
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY missing");
  }

  const model = "claude-3-5-sonnet-20241022";
  const messages = history
    .filter((entry) => entry.content.trim().length > 0)
    .slice(-12)
    .map((entry) => ({
      role: entry.role === "assistant" ? "assistant" : "user",
      content: entry.content,
    }));

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system: `${DEFAULT_SYSTEM_PROMPT} You are helping ${username} build web apps.`,
      messages,
    }),
  });

  const payload = await response.json() as {
    content?: Array<{ type?: string; text?: string }>;
    error?: { message?: string };
  };

  if (!response.ok) {
    throw new Error(payload.error?.message || "Anthropic request failed");
  }

  const text = (payload.content || [])
    .filter((part) => part.type === "text")
    .map((part) => part.text || "")
    .join("\n")
    .trim();

  if (!text) {
    throw new Error("Anthropic returned empty response");
  }

  return { text, provider: "anthropic", model };
}

async function tryOpenAICompatible(
  provider: "openai" | "groq" | "perplexity",
  endpoint: string,
  apiKey: string,
  model: string,
  username: string,
  history: ChatMessage[],
): Promise<ProviderResult> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: toOpenAIMessages(username, history),
      temperature: 0.2,
    }),
  });

  const payload = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };

  if (!response.ok) {
    throw new Error(payload.error?.message || `${provider} request failed`);
  }

  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error(`${provider} returned empty response`);
  }

  return { text, provider, model };
}

async function tryOpenAI(username: string, history: ChatMessage[]): Promise<ProviderResult> {
  const apiKey = getEnv("OPENAI_API_KEY", "OPEN_API_KEY");
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY missing");
  }

  return tryOpenAICompatible(
    "openai",
    "https://api.openai.com/v1/chat/completions",
    apiKey,
    "gpt-4o-mini",
    username,
    history,
  );
}

async function tryGroq(username: string, history: ChatMessage[]): Promise<ProviderResult> {
  const apiKey = getEnv("GROQ_API_KEY");
  if (!apiKey) {
    throw new Error("GROQ_API_KEY missing");
  }

  return tryOpenAICompatible(
    "groq",
    "https://api.groq.com/openai/v1/chat/completions",
    apiKey,
    "llama-3.1-8b-instant",
    username,
    history,
  );
}

async function tryPerplexity(username: string, history: ChatMessage[]): Promise<ProviderResult> {
  const apiKey = getEnv("PERPLEXITY_API_KEY", "PPLX_API_KEY");
  if (!apiKey) {
    throw new Error("PERPLEXITY_API_KEY missing");
  }

  return tryOpenAICompatible(
    "perplexity",
    "https://api.perplexity.ai/chat/completions",
    apiKey,
    "sonar",
    username,
    history,
  );
}

async function tryGemini(model: string, username: string, history: ChatMessage[]): Promise<ProviderResult> {
  const text = await generateWithGemini({
    model,
    username,
    history,
  });

  return {
    text,
    provider: "gemini",
    model,
  };
}

export async function generateWithFailover({
  model,
  username,
  history,
}: GenerateWithFailoverInput): Promise<ProviderResult> {
  const hint = normalizeModelHint(model);
  const attempts: Array<() => Promise<ProviderResult>> = [];

  // If the UI explicitly asks for a family, prioritize it first.
  if (hint.includes("claude") || hint.includes("anthropic")) {
    attempts.push(() => tryAnthropic(username, history));
  } else if (hint.includes("gpt") || hint.includes("openai")) {
    attempts.push(() => tryOpenAI(username, history));
  } else if (hint.includes("groq") || hint.includes("llama")) {
    attempts.push(() => tryGroq(username, history));
  } else if (hint.includes("perplexity") || hint.includes("sonar")) {
    attempts.push(() => tryPerplexity(username, history));
  } else {
    attempts.push(() => tryGemini(model || "gemini-2.5-flash", username, history));
  }

  // Global fallback chain for high availability.
  attempts.push(
    () => tryGemini(model || "gemini-2.5-flash", username, history),
    () => tryAnthropic(username, history),
    () => tryOpenAI(username, history),
    () => tryGroq(username, history),
    () => tryPerplexity(username, history),
  );

  const seen = new Set<string>();
  const uniqueAttempts = attempts.filter((fn) => {
    const key = fn.toString();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });

  const errors: string[] = [];
  for (const attempt of uniqueAttempts) {
    try {
      return await attempt();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown provider error";
      errors.push(message);
    }
  }

  throw new Error(`All AI providers failed: ${errors.join(" | ")}`);
}
