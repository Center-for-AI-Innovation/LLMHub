# vLLM Apptainer image and compute runtime for Slinky (`slurm-dev`)

## Current cluster status

| Dependency | Login (`coder` workspace) | GPU worker (`gpu-0`) | Backend pod |
|---|---|---|---|
| `apptainer` | 1.4.5 (`slurm-dev-ws:2026-11-04`) | 1.4.5 with fakeroot/userns enabled | not needed (submit only) |
| `jq` | 1.8.1 (`/usr/bin/jq`) | static binary at `/shared/llmhub/bin/jq` | not needed |
| `nc` (OpenBSD) | n/a | `/shared/llmhub/bin/nc` + libs on `/shared` | not needed |
| `find_port.sh` | n/a | `/shared/llmhub/vec-inf/find_port.sh` | `/opt/venv/.../vec_inf/find_port.sh` |
| `apptainer` wrapper | n/a | `/shared/llmhub/bin/apptainer` (`apptainer-on-nfs.sh`) | n/a |
| `vllm.sif` | n/a | `/shared/llmhub/containers/vllm.sif` (8.4 GB) | mounted at `/shared` |

`gpu-0` (`slurm-worker-gpu-0`) has 8x NVIDIA RTX PRO 6000 Blackwell GPUs
(driver 595.71 / CUDA 13.2). Do **not** build Magic Castle's
`vllm/vllm-openai:v0.19.1` here; that image lacks SM120 support. `vllm.def`
defaults to `vllm/vllm-openai:nightly`.

## Building and smoke-testing `vllm.sif`

```bash
# Sync repo files into the shared build context
rsync -a --delete --exclude .git --exclude infra/slinky/secrets.yaml \
  /home/coder/workspaces/llmhub/githubs/LLMHub/ /shared/llmhub/src/

# Submit the build job (stages on worker-local /tmp, writes final SIF to /shared)
sbatch /shared/llmhub/src/infra/slinky/apptainers/build_vllm_sif.sbatch
# Optional base image override:
# BASE_IMAGE=docker://vllm/vllm-openai:cu130-nightly sbatch ...
```

Smoke-test the SIF on a GPU (the nightly image exposes `python3` and
`/usr/local/bin/vllm`, not `python`):

```bash
srun --chdir=/tmp --partition=gpu --account=dev --gres=gpu:1 --cpus-per-task=4 --mem=16G --time=00:15:00 \
  apptainer exec --nv /shared/llmhub/containers/vllm.sif \
  python3 -c "import torch, vllm; print(vllm.__version__, torch.cuda.get_device_name(0))"
```

## Root-to-`coder` Apptainer wrapper (`apptainer-on-nfs.sh`)

In direct mode, vec-inf submits jobs as `root`. Running `/usr/local/bin/apptainer`
as real `root` forces a kernel squashfs mount (ignoring FUSE), which fails with
`bad superblock` on this cluster. Unprivileged Apptainer uses `squashfuse` and
succeeds.

Install `apptainer-on-nfs.sh` at `/shared/llmhub/bin/apptainer` (`chmod 755`),
which `environment.yaml`'s `module_load_cmd` puts first on `PATH`:

- Drops `root` to `coder` via `runuser --preserve-environment`.
- Injects `--bind /shared/llmhub/cache/huggingface:/home/coder/.cache/huggingface`
  and `--bind /shared/llmhub/cache/torch:/home/coder/.cache/torch` after the
  `exec`/`run`/`shell` subcommand so weights land on `/shared` instead of the
  tiny container home directory.

## Persistent vs ephemeral storage

The `slurm-shared` PVC was resized to **200 Gi** (RWX `longhorn`, mounted at
`/shared` on the login workspace, backend pod, and `gpu-0`). Keep all durable
job runtime artifacts on `/shared` so they survive both Coder workspace resets
and GPU worker pod restarts:

```text
/shared/llmhub/
  bin/
    apptainer                  # copy of apptainer-on-nfs.sh
    jq                         # static jq binary
    nc                         # wrapper setting LD_LIBRARY_PATH=/shared/llmhub/lib
    nvitop -> ../venvs/nvitop/bin/nvitop
    uv, uvx
  libexec/nc.openbsd           # OpenBSD netcat binary for find_port.sh
  lib/                         # libbsd.so.0, libmd.so.0 for nc.openbsd
  vec-inf/find_port.sh         # port finder sourced by sbatch scripts
  venvs/nvitop/                # persistent nvitop venv
  containers/vllm.sif          # built vLLM image
  cache/{apptainer,huggingface,torch}/
  cached_model_config.yaml     # single-node Slinky model catalog
  logs/ work/ models/ src/
```

**Ephemeral (lost on worker pod or Coder workspace restart):**

- `/tmp/apptainer-$USER` on `gpu-0`: fast worker-local build staging; safe to use
  for builds, wiped if `slurm-worker-gpu-0` restarts.
- Pod-local symlinks such as `/usr/local/bin/nvitop` (prefer `/shared/llmhub/bin/nvitop`).
- Local workspace files outside `/shared` if the Coder workspace is recreated.

## Interactive shell on `gpu-0`

From the login workspace, prefer Slurm:

```bash
srun -p gpu -N1 --pty bash
```

If you need a direct admin shell into the worker pod (e.g., when Slurm jobs are
blocked or inspecting container mounts):

```bash
kubectl -n slurm-dev exec -it slurm-worker-gpu-0 -c slurmd -- bash
```
