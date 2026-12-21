import type { Page, Route } from '@playwright/test';

/**
 * Canned API responses so the signed-in pages show real content (model cards,
 * deployments, logs, sharing) without the backend or Slurm. The suite runs in
 * CI with only Postgres. Requests not listed here go to the app as normal.
 */

export const CHAT_ID = '00000000-0000-4000-8000-000000000a11';

const MODELS = [
  {
    id: 'Qwen/Qwen3-8B',
    modelName: 'Qwen3 8B',
    description:
      'A general-purpose chat model with a long description so the card shows its "Show more" control. '.repeat(
        3,
      ),
    status: 'cold',
    size: 'Small',
    family: 'Qwen',
    variant: '',
    modelType: 'LLM',
    specs: { gpus: 1, nodes: 1, contextLength: 32768, parallelism: false },
    huggingfaceId: 'Qwen/Qwen3-8B',
    gated: null,
  },
  {
    id: 'meta-llama/Llama-3.1-70B-Instruct',
    modelName: 'Llama 3.1 70B Instruct',
    description: 'A large gated chat model.',
    status: 'cold',
    size: 'Large',
    family: 'Meta',
    variant: '',
    modelType: 'LLM',
    specs: { gpus: 4, nodes: 1, contextLength: 131072, parallelism: true },
    huggingfaceId: 'meta-llama/Llama-3.1-70B-Instruct',
    gated: 'manual',
  },
  {
    id: 'deepseek-ai/DeepSeek-R1-Distill-Llama-70B',
    modelName: 'DeepSeek R1 Distill Llama 70B',
    description: 'Shows the Country of Concern notice.',
    status: 'cold',
    size: 'Large',
    family: 'DeepSeek-AI',
    variant: '',
    modelType: 'LLM',
    specs: { gpus: 4, nodes: 1, contextLength: 131072, parallelism: false },
    huggingfaceId: 'deepseek-ai/DeepSeek-R1-Distill-Llama-70B',
    gated: null,
  },
  {
    id: 'BAAI/bge-m3',
    modelName: 'BGE M3',
    description: 'An embedding model (API only, no Chat button).',
    status: 'cold',
    size: 'Small',
    family: 'BAAI',
    variant: '',
    modelType: 'Text_Embedding',
    specs: { gpus: 1, nodes: 1, contextLength: 8192, parallelism: false },
    huggingfaceId: 'BAAI/bge-m3',
    gated: null,
  },
];

function deployments(userId: string) {
  const now = new Date();
  const base = {
    userId,
    endpointUrl: 'http://gpu-node:8000/v1',
    errorMessage: null,
    resourceAllocation: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
  };
  return [
    {
      ...base,
      id: 'dep-qwen',
      modelId: 'Qwen/Qwen3-8B',
      modelName: 'Qwen/Qwen3-8B',
      slurmJobId: '100001',
      status: 'running',
    },
    {
      ...base,
      id: 'dep-bge',
      modelId: 'BAAI/bge-m3',
      modelName: 'BAAI/bge-m3',
      slurmJobId: '100002',
      status: 'running',
    },
    {
      ...base,
      id: 'dep-llama',
      modelId: 'meta-llama/Llama-3.1-70B-Instruct',
      modelName: 'meta-llama/Llama-3.1-70B-Instruct',
      slurmJobId: '100003',
      status: 'launching',
    },
  ];
}

const LOG_LINES = [
  'INFO: Started server process',
  'WARNING: disk space is low',
  'ERROR: failed to connect to backend',
  `INFO: ${'a very long log line that must wrap or scroll inside the panel '.repeat(4)}`,
];

const CHAT_MESSAGES = [
  {
    id: 'm1',
    chatId: CHAT_ID,
    role: 'user',
    content: 'Compare two models in a table, with code.',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'm2',
    chatId: CHAT_ID,
    role: 'assistant',
    createdAt: new Date().toISOString(),
    content: [
      '# Comparison',
      '',
      'See the [model card](https://huggingface.co/Qwen/Qwen3-8B). Use `pip install vllm` first.',
      '',
      '| Model | Parameters | Context | Notes |',
      '| --- | --- | --- | --- |',
      '| Qwen3 8B | 8B | 32,768 | A general-purpose chat model with a fairly long note |',
      '| Llama 3.1 70B | 70B | 131,072 | Gated on Hugging Face; needs approval before use |',
      '',
      '```python',
      'from openai import OpenAI',
      'client = OpenAI(base_url="https://example.test/v1", api_key="YOUR_KEY")',
      'print(client.models.list())',
      '```',
      '',
      '- one',
      '- two',
    ].join('\n'),
  },
];

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });

export async function mockApi(
  page: Page,
  user: { id: string; name: string; email: string },
) {
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();

    if (path === '/api/models' && method === 'GET') return json(route, MODELS);
    if (path === '/api/chat/models')
      return json(
        route,
        MODELS.filter((m) => m.modelType === 'LLM').map((m) => ({
          id: m.id,
          name: m.modelName,
          description: m.description.slice(0, 60),
        })),
      );
    if (path === '/api/launch-defaults')
      return json(route, {
        partition: 'gpuA100x4',
        resource_type: '',
        time: '02:00:00',
      });
    if (path === '/api/slurm-accounts')
      return json(route, {
        accounts: ['bbka-delta-gpu', 'bcrc-delta-gpu'],
        defaultAccount: 'bbka-delta-gpu',
      });
    if (path === '/api/users/search')
      return json(route, {
        users: [
          { id: 'u2', name: 'Ada Lovelace', email: 'ada@illinois.edu' },
          { id: 'u3', name: 'Alan Turing', email: 'aturing@illinois.edu' },
        ],
      });

    const deps = deployments(user.id);
    if (path === '/api/models/deployments' || path === '/api/local/deployments')
      return json(route, deps);
    const m = path.match(
      /^\/api\/(?:models|local)\/deployments\/([^/]+)(\/logs|\/share)?$/,
    );
    if (m) {
      const dep = deps.find((d) => d.id === decodeURIComponent(m[1]));
      if (!dep) return json(route, { error: 'Not found' }, 404);
      if (m[2] === '/logs')
        return json(route, {
          success: true,
          logs: { stdout: LOG_LINES, stderr: LOG_LINES.slice(1, 3) },
          deployment: {
            id: dep.id,
            status: dep.status,
            modelName: dep.modelName,
            slurmJobId: dep.slurmJobId,
            errorMessage: null,
          },
          logFiles: { stdout: '/logs/out.log', stderr: '/logs/err.log' },
        });
      if (m[2] === '/share')
        return json(route, {
          authorizedUsers: [
            {
              userId: user.id,
              permission: 'owner',
              name: user.name,
              email: user.email,
            },
            {
              userId: 'u4',
              permission: 'user',
              name: 'Grace Hopper',
              email: 'ghopper@illinois.edu',
            },
          ],
          pendingInvites: [
            { id: 'inv1', email: 'pending@illinois.edu', permission: 'user' },
          ],
        });
      // Stopping fails, so the suite can scan an error toast.
      if (method === 'DELETE')
        return json(route, { error: 'The scheduler did not respond.' }, 502);
      return json(route, dep);
    }

    if (path === `/api/chat/${CHAT_ID}/contents`)
      return json(route, {
        chat: {
          id: CHAT_ID,
          title: 'Model comparison',
          userId: user.id,
          visibility: 'private',
          createdAt: new Date().toISOString(),
          isBrowserChat: false,
        },
        messages: CHAT_MESSAGES,
        votes: [],
        documents: [],
      });

    return route.fallback();
  });
}
