# LLMHub on the Slinky cluster

This folder is the standalone Helm chart and runtime toolkit for the Slinky
`slurm-dev` cluster. It deploys the frontend, backend, and PostgreSQL in
Kubernetes while scheduling model servers as Slurm jobs on the `gpu` partition
(`vllm.enabled` stays `false`).

`infra/helm/llmhub` is the local Kubernetes chart and is not used on this cluster.

| Path | Purpose |
|---|---|
| `Chart.yaml`, `templates/` | Standalone Helm chart (`sackd` sidecar, `/shared` PVC mount, worker DNS search domain) |
| `values.yaml` | Defaults for `slurm-dev`: Longhorn Postgres, registry images, `sackd`, `/shared`, direct-mode Slurm config |
| `backend.Dockerfile` | Slinky login base (`sbatch`/`squeue`/`scancel`) + Python 3.11 + FastAPI backend |
| `frontend.Dockerfile` | Production Next.js build (`next start`); migrate Job runs `pnpm db:migrate` from it |
| `apptainers/` | Blackwell `vllm.def`, `build_vllm_sif.sbatch`, root-to-`coder` `apptainer-on-nfs.sh` wrapper, and runtime docs |

## Architecture notes

- **vec-inf config:** `backend/config/infrastructures/slinky/environment.yaml`
  and `models.yaml` (`INFRASTRUCTURE=slinky`). In `values.yaml`,
  `VEC_INF_MODEL_CONFIG` points to `/shared/llmhub/cached_model_config.yaml` and
  `VEC_INF_CONFIG_DIR` points to `/shared/llmhub/src/backend/config/infrastructures/slinky`
  so live config updates can be picked up without rebuilding the backend image.
- **Worker DNS resolution:** Both `templates/backend.yaml` and
  `templates/frontend.yaml` add `slurm-workers-slurm.<namespace>.svc.cluster.local`
  to `pod.spec.dnsConfig.searches` so short worker hostnames (`gpu-0`) returned
  by vec-inf resolve for health checks and chat proxying.
- **Persistent shared storage:** The `slurm-shared` PVC (**200 Gi**, RWX
  `longhorn`, mounted at `/shared`) is shared across the Coder workspace, the
  backend pod, and `gpu-0`. Keep durable artifacts (`vllm.sif`, `jq`, `nc`,
  `find_port.sh`, `apptainer` wrapper, `nvitop`, model/HF caches, logs, and work
  dirs) under `/shared/llmhub/` so they survive Coder workspace or GPU worker
  pod restarts. Worker `/tmp` is ephemeral and used only for SIF build staging
  (see `apptainers/README.md`).

## Images and Helm deployment

Images are built in-cluster with Kaniko (no local Docker daemon in the Coder
workspace) and pushed to `registry.shadow.ncsa.illinois.edu/llmhub-backend:slinky`
and `llmhub-frontend:slinky` using the `registry-pull` secret.

```bash
helm upgrade --install llmhub infra/slinky -n slurm-dev -f infra/slinky/secrets.yaml
```

`infra/slinky/secrets.yaml` is gitignored and sets `BETTER_AUTH_SECRET`,
`USER_API_KEY_PEPPER`, and the CILogon credentials. Later upgrades can omit `-f`;
the chart preserves existing keys from the `llmhub-app` Secret.

There is no Ingress in `slurm-dev`. Port-forward from the login workspace:

```bash
kubectl -n slurm-dev port-forward svc/llmhub-frontend 3000:3000
kubectl -n slurm-dev port-forward svc/llmhub-backend 8000:8000
```

## Accessing the GPU worker

```bash
srun -p gpu -N1 --pty bash
```

Direct pod shell fallback:

```bash
kubectl -n slurm-dev exec -it slurm-worker-gpu-0 -c slurmd -- bash
```

## Current limitations / follow-ups

- **Direct mode as `root`:** The backend pod currently submits as `root`
  (`SLURM_ACCOUNT=root`, `VEC_INF_ACCOUNT=root`, `VEC_INF_EXECUTION_MODE=direct`)
  and has no `sudo` to impersonate `user01`–`user10`. `apptainer-on-nfs.sh`
  drops to `coder` on the worker so `squashfuse` can mount `vllm.sif`.
- **Slurm GRES count:** `gpu-0` has 8 physical RTX PRO 6000 Blackwell GPUs, but
  Slurm currently advertises `Gres=gpu:1`; 2-GPU models will queue until that
  count is raised.
- **Persistent workspace:** Until a dedicated persistent workspace is provisioned,
  treat the Coder home directory as temporary and keep runtime dependencies and
  build artifacts under `/shared/llmhub/`.
