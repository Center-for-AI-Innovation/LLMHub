# LLMHub on NCSA Delta and DeltaAI

Deployment kit for the service VMs of both clusters — Delta's
`dt-svc-llmaas01` and DeltaAI's `dtai-svc-llmaas01` (both
`.delta.ncsa.illinois.edu`): one script, one shared config file plus a
per-cluster override, one secrets template. The directory is named for Delta
because that is where it started; DeltaAI runs the same kit — see
[DeltaAI](#deltaai).

```
infra/delta/
├── llmhub                        the CLI: preflight · deploy · start · stop · restart · status · smoke · logs
├── config/delta.env              shared non-secret config (paths, ports, versions); its values are Delta's — committed
├── config/cluster-deltaai.env    what differs on DeltaAI, sourced before delta.env's defaults — committed
└── config/secrets.env.example    secret key names, no values — committed
```

The inference image is built separately, per cluster: `devops/apptainers/delta/`
and `devops/apptainers/deltaai/`.

It deploys the **whole stack** — PostgreSQL (Apptainer), the FastAPI backend
(uvicorn) and the Next.js frontend — from a git ref, with every runtime it
needs (uv-managed CPython, Node, pnpm) fetched into the deployment tree, so
nothing depends on what the VM happens to have installed.

## Quick start

```bash
ssh -o HostKeyAlgorithms=ecdsa-sha2-nistp256 dt-svc-llmaas01.delta.ncsa.illinois.edu
cd /path/to/LLMHub/infra/delta

# A personal staging stack (ports 5533/8100/3100), tracking a branch:
./llmhub preflight --profile staging --ref main
./llmhub deploy    --profile staging --ref main           # dry run: prints the plan
./llmhub deploy    --profile staging --ref main --apply   # ~10 min first time
./llmhub smoke     --profile staging

# Production (ports 5433/8000/3000) runs as the service user, on its own VM,
# and pins a release tag -- read "Deploying production" first:
/sw/admin/scripts/impersonate svcdeltallmhub
./llmhub deploy --apply --ref <release tag>
```

Then from your workstation:

```bash
ssh -L 3000:localhost:3000 -L 8000:localhost:8000 -o HostKeyAlgorithms=ecdsa-sha2-nistp256 dt-svc-llmaas01.delta.ncsa.illinois.edu   # dev profile
# http://localhost:3000   (frontend)    http://localhost:8000/docs   (backend)
```

`deploy` is a dry run unless given `--apply`. It re-fetches the recorded ref
each time, so **redeploying the latest commit of a branch is just
`./llmhub deploy --apply`** — the ref and SHA that were deployed are kept in
`$LLMHUB_DEPLOY_ROOT/DEPLOYED` and shown by `status`.

**Try a branch by deploying it, never by editing the checkout.** Edits left
in the checkout would ship unrecorded, so `deploy --apply` refuses it (the dry
run warns), which blocks whoever deploys next. Both list the changes and the
last `DEPLOYED` record, and `--apply` prints how to discard them. To run `main`
and a PR together, push a branch that merges both and deploy that.

`DEPLOYED`'s `by=` adds the person sudo reports behind `impersonate`
(`<netid> via svcdeltallmhub`). It is a pointer, not an audit record: it comes
from `SUDO_USER`, and the deployed ref's own kit writes it, so refs older than
this kit record the account alone. Impersonate's syslog and Slack notice are
the record of who impersonated when.

| Command | Does |
|---|---|
| `preflight` | Read-only checks (identity, tools, ref, filesystems, network, ports, image, secrets). Safe as any account, from a login node or the VM. |
| `deploy [--apply]` | Clone/fetch and check out the ref (detached) → fetch runtimes → install backend + frontend deps → start PostgreSQL → write `backend/.env` and `frontend/.env` → Drizzle migrations + `next build` → (re)start. `--recreate` rebuilds the venv and node. |
| `render` | Config changed, source did not: re-render `vec-inf-config/`, `backend/.env`, `frontend/.env` from `delta.env` + `secrets.env` + `local.env`, then restart both services. No fetch or build: as long as the backend takes to start, normally about half a minute. `NEXT_PUBLIC_*` values are baked in at build time and still need `deploy --apply`. |
| `start` / `stop [--all]` / `restart` | `stop` leaves PostgreSQL running unless `--all`. Pidfiles are written by the daemons themselves; a pidfile-less process on one of our ports is stopped or adopted only if its cwd is inside this deployment — never someone else's process. |
| `status` | What is deployed (ref, SHA, clean?), runtimes, what is running, health, log error counts. |
| `smoke [--with-sync]` | GETs against both services; `--with-sync` also exercises the catalogue write path. Never launches inference. |
| `launch-test [--nodes N] [--client SCRIPT] [--keep]` | One real inference job through the backend API: creates/uses a local test user, POSTs a deployment for `LLMHUB_TEST_MODEL` (`LLMHUB_TEST_GPUS` GPUs per node, tensor-parallel; `--nodes N`, default `LLMHUB_TEST_NODES`, pipeline-parallel across N nodes), waits for the server, runs a chat completion against the vLLM endpoint, then shuts it down (`--keep` leaves it running for a frontend session). At N > 1 it also reads the job's own files: one rank per node, every worker loaded, NCCL on CXI (`Selected provider is cxi`, `via NET/Libfabric`), the GAP-098 pair in every rank's container, no libfabric line before ready, and after the shutdown that `sacct` says CANCELLED and no node is still held. `--client SCRIPT` runs an acceptance client against the live server before the shutdown, with `LLMHUB_TEST_ENDPOINT`, `LLMHUB_TEST_KEY`, `LLMHUB_TEST_SERVED` and `LLMHUB_TEST_JOB` in its environment (the key never in argv); its exit status counts toward launch-test's. Submits a SLURM job as the account running the backend. |
| `shim` | Impersonate mode only: rebuild the shim env (the world-readable copy of the backend that `svcllmhub*` users run). `deploy` does this whenever the ref changes. |
| `check-impersonation <svcllmhub-user>` | Impersonate mode only: checks everything that user must be able to read, then runs the backend's own `check-impersonation-setup.py` (account resolution, workspace ACLs, a real `sudo` probe). No GPU. Run this before the first impersonated `launch-test`. |
| `logs <name> [-f]` | Tail a log (`backend`, `frontend`, `postgres`, `build`, `launch-test`, `shim-env`, …). |

## Profiles and where things live

**`dev` and `production` are deliberately the same shape.** They run on
different VMs, with the same ports, the same log and cache roots, and the same
service-user-only rule, so the production VM is not the first place production's
configuration is ever exercised. They differ only where they must: both VMs see
the same `/projects` and `/sw`, so the roots are keyed by profile name. `staging`
is the odd one out — a personal stack on shifted ports that anyone may run.

| | production | dev | staging |
|---|---|---|---|
| VM | the production VM | `dt-svc-llmaas01` (ssh tunnel) | either |
| ports pg / backend / frontend | 5433 / 8000 / 3000 | 5433 / 8000 / 3000 | 5533 / 8100 / 3100 |
| runs as | `svcdeltallmhub` only | `svcdeltallmhub` only | anyone in `delta_bfmz` |
| deploy root (`/projects`) | `…/svcdeltallmhub/llmhub-production` | `…/svcdeltallmhub/llmhub-dev` | `…/svcdeltallmhub/llmhub-staging` |
| shared root (`/sw`) | `/sw/llmhub/llmhub-production` | `/sw/llmhub/llmhub-dev` | `/sw/llmhub/llmhub-staging` |
| local root (`/data`, xfs) | `/data/llmhub/production` | `/data/llmhub/dev` | `/data/llmhub/staging` |
| job workspaces | `/projects/llmhub/production` | `/projects/llmhub/dev` | `/projects/llmhub/staging` |
| vec-inf log dir | `/projects/llmhub` | `/projects/llmhub` | deploy root |
| inference image | `/sw/llmhub/vllm.sif` (the symlink) | a **pinned version** | the symlink |
| ref | a release tag | usually a branch | usually a branch |

The table is Delta's. On DeltaAI the three `/projects` rows carry a `deltaai`
name — see [DeltaAI](#deltaai); the `/sw` and `/data` rows are the same.

`dev` pins an image version rather than following `vllm.sif` so that promoting a
new image changes dev and prod at separate moments, and dev can exercise a
candidate first. Update the pin — `config/delta.env` on Delta,
`config/cluster-deltaai.env` on DeltaAI — after the image passes the two-node
NCCL gate for that cluster.

Deploy root (`/projects`): source checkout, venv, logs, pidfiles, `secrets.env`,
`DEPLOYED`, `local.env`. Local root (`/data`): PostgreSQL data + password, the
postgres image, the Apptainer cache, **every rebuildable cache** (Node runtime
+ pnpm, the pnpm store, uv's cache and interpreters) **and the frontend working
copy** — `deploy` rsyncs the checkout's `frontend/` there and installs, builds
and serves from it, so `node_modules`, `.next` and the frontend `.env` never
touch `/projects` (pnpm refuses a symlinked `node_modules`). Both
survive a VM reboot; after one, run `./llmhub start`. After a VM *rebuild* the
local root is gone and `deploy --apply` recreates it.

## Deploying production

`production` is the default profile, and it has the same shape as `dev`. But it
has not yet been deployed anywhere, and the kit's other defaults still point at
the dev VM. On a new VM:

**The VM needs what the dev VM has.** `/data` must be a local xfs volume owned by
`svcdeltallmhub:delta_bfmz`, mode 0770. The VM must also have:

- `/sw` mounted read-write (deploy writes `/sw/llmhub/llmhub-production`)
- `/projects` and `/work`
- Apptainer
- a Slurm client that can submit jobs, and `sacctmgr` on the `PATH` the
  backend starts with — from 1.1.0 the backend runs it to find each user's
  Slurm accounts. `preflight` looks up `LLMHUB_TEST_CLUSTER_USER` to prove it.
- outbound HTTPS to PyPI, nodejs.org, npm, GitHub and Docker Hub
- the sudoers rule that impersonation uses: `svcdeltallmhub` → the per-user
  accounts, NOPASSWD. Delta sudo has `requiretty`, which the backend satisfies
  by running sudo under a PTY.

**Write `local.env` before the first deploy.** Create the deploy root as
`svcdeltallmhub`:

```bash
R=/projects/bfmz/svcdeltallmhub/llmhub-production; mkdir -p $R
cat > $R/local.env <<'EOF'
LLMHUB_VM_HOST=<production VM>.delta.ncsa.illinois.edu
LLMHUB_EXECUTION_MODE=impersonate
LLMHUB_TEST_CLUSTER_USER=svcllmhub<netid>
EOF
```

- **`LLMHUB_VM_HOST`:** the default is `dt-svc-llmaas01`, and `deploy` refuses
  to run on any other host.
- **`LLMHUB_EXECUTION_MODE`:** without it the stack starts in direct mode with no
  error, and every job runs as `svcdeltallmhub` on `LLMHUB_SLURM_ACCOUNT`.
- **`LLMHUB_CLUSTER`:** the cluster is detected *before* `local.env` is read. On a
  VM with no Slurm client and a host name that does not start with `dt-`, export
  `LLMHUB_CLUSTER=delta` on the command line.

**Always pass `--ref` with a release tag.** The built-in default, `v0.1.1`, comes
from before impersonation: the backend at that tag defines none of the
`VEC_INF_*` impersonation settings, so they are dropped. The tag must also include
`frontend/lib/cluster-username.ts`, which is how the frontend sends
`clusterUsername`. `v1.0.0` has the backend half but not this.

```bash
./llmhub preflight --ref <tag>
./llmhub deploy    --ref <tag>            # dry run
./llmhub deploy    --ref <tag> --apply
./llmhub check-impersonation svcllmhub<netid>   # real sudo probe, no GPU -- must pass first
./llmhub launch-test                     # before enabling CILogon -- see below
```

**Who the service can launch as.** Scope the sudoers rule to the accounts the
service may launch jobs as, and restrict the CILogon client to the Illinois
identity provider.

**Nothing restarts the stack after a reboot.** Ordinary users cannot use
`crontab`, and their services do not linger. On a VM you administer, a systemd
unit that runs `./llmhub start` as `svcdeltallmhub` closes this gap.

**Production follows the `/sw/llmhub/vllm.sif` symlink**, so re-pointing it
changes production at once. Dev's image is pinned, so dev does not move.

## DeltaAI

The same kit deploys to DeltaAI's VM, `dtai-svc-llmaas01.delta.ncsa.illinois.edu`
— an x86_64 VM driving aarch64 GH200 compute nodes. There is no separate
DeltaAI kit on purpose: a second copy is how two deploy recipes drift apart.

**The cluster is read from Slurm's `ClusterName`** — `delta-gh` is DeltaAI,
anything else is Delta — not from `uname -m`, because both VMs are x86_64.
Set `LLMHUB_CLUSTER=delta|deltaai` to override. `config/cluster-deltaai.env`
is sourced before `delta.env`'s defaults and holds only what differs:

| | Delta (`delta.env`) | DeltaAI (`cluster-deltaai.env`) |
|---|---|---|
| account | `bfmz-delta-gpu` | `bfmz-dtai-gh` |
| partition / GPU type | `gpuA100x4-interactive` / `nvidia_a100` | `ghx4-interactive` / `nvidia_gh200_120gb` |
| dev image pin | `vllm-v0.19.1-slingshot-v3.sif` | `vllm-v0.28.0-slingshot-deltaai.sif` |
| job pre-command (`module_load_cmd`) | none | `export SLURM_NETWORK=disable_rdzv_get` (the site value); on 1-node jobs also `APPTAINERENV_NCCL_NET_PLUGIN=none` |
| catalog (`models.yaml`) | `backend/config/models.yaml` as is | that, through `config/models-deltaai.yaml` (`render-models.py`): five 2-node A100 entries at 1 node TP=4, no Mllama, no 405B, Qwen3-235B at 2 nodes TP=4 PP=2 |
| fit-estimator hardware table (`LLMHUB_HARDWARE_TABLE`) | `delta` | `delta-ai-ncsa` |
| VM | `dt-svc-llmaas01` | `dtai-svc-llmaas01` |

**The `/projects` roots carry the cluster.** `/projects` is the one filesystem
the clusters share and `svcdeltallmhub` is the same account on both, so a root
keyed on profile or user alone would collide:

| | Delta | DeltaAI |
|---|---|---|
| deploy root | `/projects/bfmz/<user>/llmhub-<profile>` | `/projects/bfmz/<user>/llmhub-deltaai-<profile>` |
| job workspaces | `/projects/llmhub/<profile>` | `/projects/llmhub/deltaai/<profile>` |
| vec-inf log dir | `/projects/llmhub` | `/projects/llmhub/deltaai` |

Each of these gets a `.llmhub-cluster` stamp. `deploy` refuses to write into a
root stamped for the other cluster — checked before its first write — and
`preflight` lists every root and fails if `LLMHUB_CLUSTER` disagrees with the
scheduler. `/sw`, `/u` and `/data` are per-cluster or per-VM and keep their
names.

**A new stack needs its `local.env` before its first deploy**, exactly as
Delta's does, or it comes up in direct mode with every job running as
`svcdeltallmhub` itself:

```bash
printf 'LLMHUB_EXECUTION_MODE=impersonate\nLLMHUB_TEST_CLUSTER_USER=svcllmhub<netid>\n' \
    > /projects/bfmz/svcdeltallmhub/llmhub-deltaai-dev/local.env
```

Four things that look wrong on DeltaAI and are not:

- **`infrastructures/delta/environment.yaml` is the render template on both
  clusters.** Every cluster-specific field is overwritten; its
  `allowed_values` names only Delta partitions, but vec-inf treats that list as
  advisory (the field is `Union[Literal[…], str]`).
- **`backend/config/infrastructures/delta-ai-ncsa/` is not DeltaAI's config.**
  It holds Campus Cluster paths, and nothing in this kit reads it.
- **The backend may log `Infrastructure: campus-cluster` at startup.** It guesses
  from the host name, and a short `dtai-svc-llmaas01` matches no pattern. That
  is cosmetic: `VEC_INF_CONFIG_DIR` in `backend/.env` is an absolute override,
  and `deploy` refuses to run a dev or production stack without it.
- **A single-node job runs without the OFI network plugin.** vec-inf starts
  single-node servers from the batch step, which has no Slingshot VNI, so the
  plugin could not open CXI anyway (collectives run over NVLink in-node) — and
  trying prints `cxip_nic_get_rgroup_vni(): Failed to find valid default rgroup
  and vni`, which vec-inf reads as fatal and which no `FI_LOG_PROV` value
  silences. `module_load_cmd` switches it off for 1-node jobs only. Multi-node
  goes through `srun`, gets a VNI and selects CXI.

## Things about the service VMs the script encodes

Each of these broke a deployment when ignored. They were learned on Delta's VM;
DeltaAI's is the same template, and a 2026-09-21 probe found the same apptainer
1.5.1, the same tmpfs `/var/tmp`, a 149 G xfs `/data` owned by `svcdeltallmhub`,
and the same Python 3.9.

- **`apptainer pull` is run with `APPTAINER_IGNORE_PROOT=1`.** The VMs' apptainer
  1.5.1 has no suid helper and no subuid range, so it wraps the OCI→SIF
  conversion in proot, and proot-wrapped `mksquashfs` segfaults (exit 139) —
  on the 150 MB postgres image here as on the 22 GB vLLM image on the cluster.
  Pulling needs no root emulation.
- **`/projects/bfmz` has a project inode quota** (750k soft / 825k hard) and
  one frontend install is ~150k files. Two stacks on `/projects` hit the hard
  limit on 2026-08-27 — it surfaces as `Disk quota exceeded` on a shell
  redirect and as pnpm `ENOENT … mkdir …_tmp_…` mid-import. That is why every
  cache lives on `/data`. `preflight` reports the quota (`lfs quota -p`).
- **`/projects` is Lustre, mounted `nodev`** — PostgreSQL and Apptainer will
  not run from it. **`/var/tmp` is tmpfs** — the 2026-08-20 staging database
  lived there and was gone after the 2026-08-25 reboot. **`/tmp` is 4 G.**
  `/data` (150 G xfs, `svcdeltallmhub:delta_bfmz` 0770) is the only durable
  local disk; `preflight` refuses a tmpfs local root.
- **The VM has Python 3.9 and no `uv`, `node`, `pnpm`, `psql`.** The backend
  needs ≥3.10 and the frontend needs Node ≥20.9. `deploy` bootstraps `uv`
  with the system Python, lets it fetch CPython, downloads the Node tarball
  (checksum-verified) and installs pnpm into it. Versions are pinned in
  `delta.env`. Every cache is kept out of `$HOME` (NFS, quota).
- **The backend's `Settings` forbids unknown keys** — a key the deployed
  version does not define aborts startup (`Extra inputs are not permitted`).
  `deploy` writes only keys present in that checkout's `config.py`, so one
  config serves every release. It also means a key that release lacks is
  dropped without warning.
- **The schema belongs to the frontend.** Drizzle migrations create the tables
  the backend reads; `pnpm build` runs them, which is why PostgreSQL is
  started before the build and why the build is part of `deploy`.
- **SSH host trust is central.** `/etc/ssh/ssh_config` pins `dt-svc*` to
  `/etc/ssh/ssh_known_hosts` with no personal exceptions; the ed25519 entry
  for this VM is stale (re-imaged 2026-06-02), the ecdsa one is current.
  `-o HostKeyAlgorithms=ecdsa-sha2-nistp256` verifies against the site file
  without weakening checking. Never use `StrictHostKeyChecking=no`.
- **Access is loopback + SSH tunnel.** Nothing binds `0.0.0.0`. A public
  hostname needs a reverse proxy in front of the VM; `/data` already holds a
  certificate for `llmhub-dev.delta.ncsa.illinois.edu`, but no proxy is
  configured.
- **Nothing restarts after a reboot.** `crontab` is PAM-denied for ordinary
  users and user services do not linger; after a VM reboot someone runs
  `./llmhub start` (state on `/data` and `/projects` is intact). Set `LLMHUB_PUBLIC_URL` to the public origin when that lands —
  it is baked into the frontend build and into the CILogon redirect URI.

## Inference config and `local.env`

`deploy` renders `backend/config/infrastructures/delta/environment.yaml` — the
template on both clusters — into `$LLMHUB_DEPLOY_ROOT/vec-inf-config/` (image
path, partition, GRES type, time, cache binds, log dir, and on DeltaAI the job
pre-command — all from `delta.env` and the cluster file) and points the backend at it via
`VEC_INF_CONFIG_DIR`. So a staging stack can run a different vLLM image or
partition without editing the checkout or touching `/sw/llmhub`.

Per-stack overrides go in `$LLMHUB_DEPLOY_ROOT/local.env`, sourced after
`delta.env` — leaf values only (an image path, a partition), e.g.:

```bash
LLMHUB_VLLM_SIF=/work/nvme/<allocation>/$USER/vllm-v0.19.1-slingshot.sif   # a candidate built from devops/apptainers/delta
```

Three things about the rendered inference config, each found by a failed job:

- **The Hugging Face model cache is service-populated and read-only in jobs.**
  Only the backend service account writes to `LLMHUB_HF_CACHE`. The first launch
  of a public model that isn't cached yet starts a download as that account; the
  deployment shows "Downloading weights" and its job is submitted once the
  download finishes. Inference jobs get a read-only bind
  and run with Hub offline mode, so impersonated accounts cannot download into
  or modify weights another account will load. The bind only covers the
  container: also strip the host ACL entries earlier launches granted, e.g. for
  each `svcllmhub*` account,
  `setfacl -R -x u:<account> "$LLMHUB_HF_CACHE"` and
  `setfacl -R -d -x u:<account> "$LLMHUB_HF_CACHE"`, then check with `getfacl`
  that only the service account can write.
- **Audit old gated weights before enabling this configuration.** Move or
  delete gated repositories already present in `/projects/modelcache/public`
  and `/projects/modelcache/public/huggingface`; existing files in those
  public locations bypass the protected store. The backend keeps new gated
  downloads under `MODEL_STORE_ROOT` (default `/projects/modelcache/restricted`),
  which must remain accessible only to the service account.

- **Compile caches are per user.** vLLM 0.19 compiles at startup and writes
  under `TORCHINDUCTOR_CACHE_DIR`, which `VEC_INF_ENV` sets to
  `$HOME/.cache/torch_inductor`: `$HOME` expands in the job, where vec-inf
  binds the launching account's `<work_dir>/.vec-inf-cache` at `$HOME/.cache`.
  vLLM's own `torch_compile_cache` lands beside it. Nothing is shared between
  accounts. A shared writable cache failed for every account added after its
  subdirectories existed: default ACLs don't reach existing directories. A `local.env` that
  overrides `LLMHUB_VEC_INF_ENV` must keep that entry, single-quoted so `$HOME`
  stays literal; `preflight` checks it.
- **`FI_LOG_PROV=none` in `VEC_INF_ENV`.** The Slingshot image sets
  `FI_LOG_LEVEL=warn`; libfabric's CXI provider then writes endpoint-close
  warnings to stderr, and vec-inf marks the job FAILED on the first stderr line
  matching `unable to` before the server is up — on a healthy job. libfabric
  accepts only `warn|trace|info|debug` (anything else means warn), so the
  provider filter is the switch. (jobs 21500607, 21500755)
- **No `CUDA_VISIBLE_DEVICES` in `VEC_INF_ENV`.** vec-inf passed every
  variable in one comma-joined `--env`, which Apptainer splits on commas, so
  any multi-GPU job (`0,1,2,3`) died with `1 must be formatted as key=value`
  (job 21500226). The backend now emits one `--env` flag per variable, drops
  any `CUDA_VISIBLE_DEVICES` field from `VEC_INF_ENV` — bare, shell-quoted,
  or a comma-separated device list — and appends
  `CUDA_VISIBLE_DEVICES=$CUDA_VISIBLE_DEVICES` itself. LLMHub#56.

## Impersonation (jobs as `svcllmhub<netid>`)

`LLMHUB_EXECUTION_MODE=impersonate` (put it in `local.env`) makes the backend
launch each job as the requesting user's service account: it creates
`/projects/llmhub/<user>` with ACLs, resolves that account's SLURM allocation
with `sacctmgr` (run as the account running the backend; releases before 1.1.0
used `/sw/user/scripts/accounts`), and runs
`sudo -u <user> -i -- <python> -m app.utils.vec_inf_launch_shim` under a PTY.
Two consequences the kit encodes:

1. **Service-user-only.** The sudo rule is `svcdeltallmhub → svcllmhub*`, and
   only `svcdeltallmhub` can write under `/projects/llmhub`. `deploy`, `start`,
   `render`, `launch-test` refuse impersonate mode under any other account.
2. **The impersonated user is a different Unix user** (groups `grp_202`,
   `delta_bgns`) that cannot read anything under `/projects/bfmz/…`. So in this
   mode everything it needs lives under `LLMHUB_SHARED_ROOT`
   (`/sw/llmhub/llmhub-<profile>`, world-readable):
   - `vec-inf-config/` — `VEC_INF_CONFIG_DIR` (vec-inf silently falls back to
     Vector's defaults when it cannot read this);
   - `shim-env/` + `python/` — a **non-editable** install of the deployed backend
     on its own Python (`VEC_INF_IMPERSONATE_PYTHON`), rebuilt whenever the
     deployed ref changes. `status` warns when it lags the deployed ref. Without
     this, the copy the users run drifts from the API server's code;
   - `containers/<image>.sif` — **only** if `LLMHUB_VLLM_SIF` is not
     world-readable. It normally is (`/sw/llmhub/vllm.sif`), so no copy is made.

   **The two site roots have different jobs.** `/sw/llmhub` holds the backend
   vec-inf config and `.yaml` and everything an impersonated user must *read*;
   `/projects/llmhub` holds *logs* — the per-user job workspaces and
   `LLMHUB_VEC_INF_LOG_DIR`. Do not put deployment material in the latter.

   **`/sw/llmhub` has no default ACLs**, so `LLMHUB_UMASK=007` would render
   everything unreadable to `svcllmhub*` and break launches silently. The
   explicit `umask 022` + `chmod -R o+rX` in `shim_env_build()` and
   `render_vec_inf_config()` are what prevent that, and `preflight` now verifies
   the result rather than assuming it.

Operator sequence (the `dev` profile on `dt-svc-llmaas01`, as the service user;
one stack per profile per VM):

```bash
ssh -o HostKeyAlgorithms=ecdsa-sha2-nistp256 dt-svc-llmaas01.delta.ncsa.illinois.edu   # ON THE VM — deploy refuses elsewhere
/sw/admin/scripts/impersonate svcdeltallmhub
cd <checkout of main>/infra/delta      # svcdeltallmhub must be able to read it (it is in delta_bfmz)
R=/projects/bfmz/svcdeltallmhub/llmhub-dev; mkdir -p $R
printf 'LLMHUB_EXECUTION_MODE=impersonate\nLLMHUB_TEST_CLUSTER_USER=svcllmhub<netid>\n' > $R/local.env
# no LLMHUB_VLLM_SIF override: the image is readable by everyone,
# so it is used in place and no copy is made under the shared root.
./llmhub preflight --profile dev --ref main
./llmhub deploy --apply --profile dev --ref main    # + shim env and shared config under /sw/llmhub
./llmhub check-impersonation svcllmhub<netid> --profile dev         # no GPU; must pass first
./llmhub launch-test --profile dev                                   # job runs as svcllmhub<netid>
```

`launch-test` calls the backend API directly with `LLMHUB_TEST_CLUSTER_USER`.
Impersonated job logs are under `/projects/llmhub/<user>/`.

## Secrets

`deploy` creates `$LLMHUB_SECRETS_FILE` (default `$LLMHUB_DEPLOY_ROOT/secrets.env`,
mode 0600) from `config/secrets.env.example` on first run, generating
`BETTER_AUTH_SECRET` and `USER_API_KEY_PEPPER`. Everything else — CILogon
client, always-on vLLM endpoint, S3 — is filled in by hand, then `deploy
--apply` again. Without CILogon the frontend runs with local accounts, which
is fine for staging. Keep the pepper stable: rotating it invalidates every
user API key.

## Enabling CILogon

Local accounts are the default. CILogon needs four things, in this order:

1. A TLS front on the VM at the public name. Ports below 1024 need root, so
   this is an admin step: proxy `/` → `127.0.0.1:<frontend port>`, and keep the
   backend internal. On `dt-svc-llmaas01`, `httpd` is installed but `mod_ssl`
   is not. The cert/key in `/data` there are for
   `llmhub-dev.delta.ncsa.illinois.edu` and expired 2026-09-30. A production
   name needs its own.
2. A CILogon OIDC client registered for the redirect URI
   `<public origin>/api/auth/oauth2/callback/cilogon` and the
   `org.cilogon.userinfo` scope.
3. `LLMHUB_PUBLIC_URL=https://<public name>` in `local.env` — one origin only;
   CILogon will not redirect to `localhost`, so the tunnel and CILogon are
   mutually exclusive.
4. `CILOGON_CLIENT_ID`, `CILOGON_CLIENT_SECRET` (and the discovery URL / skin
   if not the defaults) in `secrets.env`, then `./llmhub deploy --apply`.
   Use `deploy`, not `render`: `LLMHUB_PUBLIC_URL` is baked into the frontend
   build. After that, `render` is enough for a change to secrets only.

With CILogon on, `OAUTH_MAPFILE_PATH` (default `/sw/grid-security/oauth-mapfile`)
requires the ePPN (`eppn` claim) from each CILogon sign-in to match the
mapfile's first column. A missing ePPN denies sign-in. The matching row's
second column is the cluster username used for model launches and Slurm
account lookups; it can differ from the ePPN's local part (ACCESS ePPNs often
do), so launches are refused when the ePPN is not listed. Set
`OAUTH_MAPFILE_PATH=` in `local.env` to disable the check; the cluster
username then comes from the email.
The frontend logs a security warning when CILogon authentication succeeds
and the mapfile check denies access.

Run `launch-test` at least once **before** step 4. It signs up a local test
user (stored in `$LLMHUB_DEPLOY_ROOT/test-user.env`), and turning CILogon on
turns local sign-up off. Once the user exists, later runs find it in the
database.

## Inference jobs and the vLLM image

`smoke` never launches a model. `POST /api/models/deployments` submits a real
SLURM job as the account running the backend (`VEC_INF_EXECUTION_MODE=direct`)
or as `svcllmhub<netid>` (`impersonate`, service user only, PR #40) using
`/sw/llmhub/vllm.sif` — or, on `dev`, the pinned version. `render` writes the
path into the vec-inf config; rebuilding the image is a cluster job, not a VM
step, and each cluster has its own, because `/sw` is per-cluster and the compute
nodes differ.

- **Delta** — `devops/apptainers/delta/`: Slingshot NCCL, and the
  proot/`mksquashfs` failure that rules out a one-shot `apptainer build` there.
- **DeltaAI** — `devops/apptainers/deltaai/`: aarch64, and **not** Delta's
  vLLM version. DeltaAI's `libfabric.so.1` and `libcxi.so.1` need glibc 2.38,
  and every arm64 `vllm/vllm-openai` tag before v0.28.0 is Ubuntu 22.04 with
  glibc 2.35, so v0.28.0 is the earliest base that can carry the fabric.

## Troubleshooting

- **`deploy` fails in the build step** — `./llmhub logs build`. The usual cause
  is the database: `./llmhub status` should show postgres up.
- **`backend not healthy after 600 s — its process is still running, NOT
  stopped`** — the backend imports its code from `/projects` and syncs the
  model catalog before `/api/health` answers: about half a minute normally,
  minutes when `/projects` is slow. The frontend was not started.
  `./llmhub start --profile <p>` keeps that backend, waits for `/api/health`
  again, and starts the frontend; `./llmhub stop --profile <p>` gives up on it.
  A backend that exits before answering fails at once, with its log.
  `LLMHUB_BACKEND_START_TIMEOUT` sets the wait.
- **Backend starts, every model sync fails with `relation "AvailableModel"
  does not exist`** — migrations did not run; `./llmhub deploy --apply`.
- **`Permission denied` creating the deploy root under the service user's
  directory** — `ls` shows the ACL *mask* in the group column;
  `getfacl` shows the real `group::` entry. The root has to be created by
  `svcdeltallmhub` once.
- **Port held, no pidfile** — someone else's process. `ss -ltnp | grep <port>`.
- **Apptainer `squashfuse_ll exited` / image errors** — `rm -rf
  /data/llmhub/<profile>/apptainer/cache` and rerun.
