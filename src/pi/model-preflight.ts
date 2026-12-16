import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

import { VERSION as BUNDLED_PI_SDK_VERSION } from "@earendil-works/pi-coding-agent";

import type { ModelSelection } from "../contracts/types.js";
import { createPiSessionBootstrap, describeUnresolvedModel } from "./session-adapter.js";

export interface PiModelPreflightOptions {
  agentDir?: string;
  model?: ModelSelection;
  judgeModel?: ModelSelection;
}

/**
 * Pi's built-in default for the `openrouter` provider (`defaultModelPerProvider`
 * in `@earendil-works/pi-coding-agent`). Used only to name a model in the
 * missing-credentials error. A run with `OPENROUTER_API_KEY` set and no
 * `--model` lets Pi select this model itself.
 */
const OPENROUTER_DEFAULT_MODEL_ID = "moonshotai/kimi-k2.7-code";

/**
 * Env vars Pi reads for built-in providers. Mirrors `getApiKeyEnvVars` in
 * `@earendil-works/pi-ai` so a missing key can name the variable. A
 * `models.json` `apiKey` wins over this table.
 */
const PROVIDER_API_KEY_ENV: Readonly<Record<string, string>> = {
  "ant-ling": "ANT_LING_API_KEY",
  openai: "OPENAI_API_KEY",
  azure: "AZURE_OPENAI_API_KEY",
  nvidia: "NVIDIA_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  google: "GEMINI_API_KEY",
  "google-vertex": "GOOGLE_CLOUD_API_KEY",
  groq: "GROQ_API_KEY",
  cerebras: "CEREBRAS_API_KEY",
  xai: "XAI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  "vercel-ai-gateway": "AI_GATEWAY_API_KEY",
  zai: "ZAI_API_KEY",
  "zai-coding-cn": "ZAI_CODING_CN_API_KEY",
  mistral: "MISTRAL_API_KEY",
  minimax: "MINIMAX_API_KEY",
  "minimax-cn": "MINIMAX_CN_API_KEY",
  moonshotai: "MOONSHOT_API_KEY",
  "moonshotai-cn": "MOONSHOT_API_KEY",
  huggingface: "HF_TOKEN",
  fireworks: "FIREWORKS_API_KEY",
  together: "TOGETHER_API_KEY",
  baseten: "BASETEN_API_KEY",
  opencode: "OPENCODE_API_KEY",
  "opencode-go": "OPENCODE_API_KEY",
  "kimi-coding": "KIMI_API_KEY",
  meta: "META_API_KEY",
  "cloudflare-workers-ai": "CLOUDFLARE_API_KEY",
  "cloudflare-ai-gateway": "CLOUDFLARE_API_KEY",
  xiaomi: "XIAOMI_API_KEY",
  "github-copilot": "COPILOT_GITHUB_TOKEN",
  anthropic: "ANTHROPIC_API_KEY",
};

/**
 * This does not send a request, so a model the provider rejects at request
 * time (e.g. `model_not_found` for the account) still surfaces per case.
 * A missing key or login fails here, once, before any case starts.
 */
export async function preflightPiModels(options: PiModelPreflightOptions): Promise<string[]> {
  const bootstrap = await createPiSessionBootstrap({
    runtimeDir: tmpdir(),
    credentialsAgentDir: options.agentDir,
  });
  const { modelRuntime, settingsManager } = bootstrap;
  const runner = resolveRunnerModel(options, settingsManager, modelRuntime);

  const checks: Array<{ role: "runner" | "judge"; selection: ModelSelection }> = [];
  const issues: string[] = [];
  if (!runner) {
    issues.push(missingDefaultModelMessage(bootstrap.credentialsAgentDir));
  } else {
    checks.push({ role: "runner", selection: runner });
  }
  if (options.judgeModel && !sameModel(options.judgeModel, runner)) {
    checks.push({ role: "judge", selection: options.judgeModel });
  }

  for (const { role, selection } of checks) {
    const model = modelRuntime.getModel(selection.provider, selection.id);
    if (!model) {
      issues.push(`${capitalize(role)} model: ${describeUnresolvedModel(modelRuntime, selection)}`);
      continue;
    }
    const authProblem = await findAuthProblem(modelRuntime, model);
    if (authProblem !== null) {
      const detail = authProblem ? ` ${authProblem}` : "";
      issues.push(
        `Runtime pi-sdk: ${role} model ${selection.provider}/${selection.id} has no credentials for provider ` +
          `"${selection.provider}" in ${bootstrap.credentialsAgentDir}.${detail} ${credentialHint(modelRuntime, selection.provider)}`,
      );
    }
  }
  return issues;
}

/**
 * A warning when the `pi` CLI on PATH is a different major version than the
 * Pi SDK bundled with arc-skill-eval, or null when they match or no CLI is
 * found. Model catalogs, providers, and auth can differ across majors.
 */
export function detectPiCliVersionSkew(): string | null {
  const result = spawnSync("pi", ["--version"], {
    encoding: "utf8",
    timeout: 3_000,
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (result.error || result.status !== 0) return null;
  const cliVersion = /\d+\.\d+\.\d+/u.exec(result.stdout)?.[0];
  if (!cliVersion || majorVersion(cliVersion) === majorVersion(BUNDLED_PI_SDK_VERSION)) return null;

  return `Warning: Pi CLI ${cliVersion} on PATH and the bundled Pi SDK ${BUNDLED_PI_SDK_VERSION} are different major versions. ` +
    "Their model catalogs and providers can differ, so a model that works in `pi` may not resolve here. " +
    "Update arc-skill-eval or your Pi CLI so the major versions match.";
}

type PiBootstrap = Awaited<ReturnType<typeof createPiSessionBootstrap>>;

function resolveRunnerModel(
  options: PiModelPreflightOptions,
  settingsManager: PiBootstrap["settingsManager"],
  modelRuntime: PiBootstrap["modelRuntime"],
): ModelSelection | undefined {
  if (options.model) return options.model;

  const provider = settingsManager.getDefaultProvider();
  const id = settingsManager.getDefaultModel();
  const saved = provider && id ? { provider, id } : undefined;
  if (saved && modelRuntime.getModel(saved.provider, saved.id) && modelRuntime.hasConfiguredAuth(saved.provider)) {
    return saved;
  }

  const available = modelRuntime.getAvailableSnapshot();
  const preferred = available.find(
    (model) => model.provider === "openrouter" && model.id === OPENROUTER_DEFAULT_MODEL_ID,
  );
  const chosen = preferred ?? available[0];
  if (chosen) return { provider: chosen.provider, id: chosen.id };
  return saved;
}

function missingDefaultModelMessage(agentDir: string): string {
  return `Runtime pi-sdk: no model is selected and no credentials are configured in ${agentDir}. ` +
    `Set OPENROUTER_API_KEY and pass --model openrouter/${OPENROUTER_DEFAULT_MODEL_ID}, ` +
    "or log in with `pi` (/login), or pass --model <provider/model> for a provider that already has a key.";
}

function credentialHint(
  modelRuntime: PiBootstrap["modelRuntime"],
  provider: string,
): string {
  const envVar = envVarForProvider(modelRuntime, provider);
  if (envVar) return `Set ${envVar}, or log in with \`pi\` (/login).`;
  return "Log in with `pi` (/login), or set the provider's API key.";
}

function envVarForProvider(modelRuntime: PiBootstrap["modelRuntime"], provider: string): string | undefined {
  const configured = modelRuntime.getRegisteredProviderConfig(provider)?.apiKey;
  return envVarFromApiKey(configured) ?? PROVIDER_API_KEY_ENV[provider];
}

function envVarFromApiKey(apiKey: string | undefined): string | undefined {
  if (!apiKey) return undefined;
  const value = apiKey.startsWith("$") ? apiKey.slice(1) : apiKey;
  if (/^[A-Z_][A-Z0-9_]*$/.test(value) && /(?:API|KEY|TOKEN|SECRET|AUTH|CREDENTIAL)/.test(value)) {
    return value;
  }
  return undefined;
}

async function findAuthProblem(
  modelRuntime: Awaited<ReturnType<typeof createPiSessionBootstrap>>["modelRuntime"],
  model: NonNullable<ReturnType<typeof modelRuntime.getModel>>,
): Promise<string | null> {
  try {
    return (await modelRuntime.getAuth(model)) ? null : "";
  } catch (error) {
    // e.g. models.json references an API-key environment variable that isn't set.
    return error instanceof Error ? error.message : String(error);
  }
}

function majorVersion(version: string): string {
  return version.split(".")[0] ?? version;
}

function sameModel(a: ModelSelection, b: ModelSelection | undefined): boolean {
  return b !== undefined && a.provider === b.provider && a.id === b.id;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
