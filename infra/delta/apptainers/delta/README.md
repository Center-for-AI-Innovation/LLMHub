# vLLM image for LLMHub on NCSA Delta (x86_64, Slingshot)

The inference image vec-inf launches on Delta: upstream `vllm/vllm-openai:v0.19.1`
plus what it needs to use Delta's **Slingshot** fabric for multi-node NCCL, plus
**Ray** for vec-inf's multi-node launcher. The stock image in
`infra/magic-castle/apptainers/` (built for Magic Castle Radiant) has none of that; on Delta it would run, but NCCL would
fall back to TCP sockets — which looks like success and performs like failure.

The Delta deployment serves it from `/sw/llmhub/vllm.sif` (`LLMHUB_VLLM_SIF` in
`infra/delta/config/delta.env`), so impersonated users can read it. DeltaAI's
image is a different recipe: `../deltaai/`.

| File | What it is |
|---|---|
| `vllm-v0.19.1-slingshot.def` | the recipe |
| `build-vllm-slingshot.sbatch` | the only supported way to build it |

## Build

```bash
cd infra/delta/apptainers/delta
sbatch build-vllm-slingshot.sbatch /work/nvme/<allocation>/$USER/vllm-v0.19.1-slingshot.sif
```

The output path is required — the image is ~9 GB and belongs on scratch
(`/work/nvme`), not in this checkout or on a quota-bearing `/projects` tree.
`/work` is one filesystem on Delta and DeltaAI, so give each cluster's image a
distinct name. It runs on the CPU partition with 16 cores. Compiling the plugin
in `%post` included, build job 25186408 took 9 min 13 s.

Do **not** run `apptainer build` on the `.def` directly. `%setup` needs
`VLLM_RECIPE_DIR`, which the sbatch exports, and refuses to run without it.

## Why it is built this way — Delta-specific, each one load-bearing

- **Two steps, and the pack step runs with `APPTAINER_IGNORE_PROOT=1`.** Delta
  has no `apptainer-suid` and no `/etc/subuid` entry for ordinary users, so
  apptainer emulates root with proot, and `mksquashfs` under proot SIGSEGVs
  (exit 139) on a tree this size. It is not memory: it died at 150 GB allocated
  and 35 GB used. The sbatch falls back to calling `mksquashfs` directly and
  assembling the SIF by hand if the preferred path fails.
- **The NCCL plugin is compiled in `%post`**, as in the DeltaAI recipe and
  NCSA's NGC images. It is aws-ofi-nccl 1.16.3, built from upstream's release
  tarball and pinned by sha256. 1.16.3 is the version of the prebuilt binary this
  recipe used to ship. Like that binary, the plugin links the CUDA runtime
  statically. `%post` runs under apptainer's fakeroot here, as it does on
  DeltaAI. Packing runs `mksquashfs` under proot unless
  `APPTAINER_IGNORE_PROOT=1` is set, as the build script's pack step does.
  - **The link needs the host's `libnl-3`.** `libcxi.so.1` asks for symbol
    version `libnl_3`, and the image's `libnl-3` defines none. The host copy is
    kept for the link only, then deleted, so it never reaches run time.
  - **Two run-time differences from the prebuilt binary.** The plugin now loads
    the image's `libhwloc` (Ubuntu's), not the host's. It is built by the
    image's GCC 11 against CUDA 12.9's static runtime; the prebuilt was built
    with RHEL's GCC 13.
- **Host libraries are injected, then pruned against the image.** `%files`
  stages the host libraries that `libfabric` and the plugin need. `%post` keeps
  only the ones the image lacks. Keeping the rest would put Delta's OpenSSL
  3.2.2 ahead of the image's 3.0.2, and break Python's TLS, i.e. HuggingFace
  downloads.
- **Cray libfabric 2.3.1 is copied from the host.** CXI is compiled *into*
  `libfabric.so.1` on Delta (it imports from `libcxi.so.1`), so there is no
  `FI_PROVIDER_PATH`, and `libcxi.so.1` is a hard requirement.
- **The recipe ships inside the image**, at `/opt/cray-shim/recipe/`. A two-step
  build records only a stub as the SIF's `Def.FILE`, so
  `apptainer inspect --deffile` would otherwise succeed and say nothing.
- **The fabric environment is baked in, and `FI_LOG_LEVEL` is not.** The image
  sets `FI_CXI_RDZV_THRESHOLD=8192` and `FI_CXI_RDZV_GET_MIN=0` ("the pair"),
  which stop silent corruption of cross-node `all_reduce` on DeltaAI (job
  3533388); Delta measured clean without it, so here it is defence in depth,
  kept the same on both clusters. It also sets `FI_CXI_DISABLE_HOST_REGISTER=1`
  and `FI_MR_CACHE_MONITOR=userfaultfd`:
  - NCSA's Delta `aws-ofi-nccl` module has set both since 2026-09-29, after a
    multi-node FSDP2 job deadlocked without them (SUP-30043).
  - The DeltaAI image sets them too.

  `FI_LOG_LEVEL=warn` is gone because vec-inf reads libfabric's warnings as a
  failure. The build checks all of this in the image.

## Validate before promoting

A CPU-node import check proves almost nothing. Before an image replaces
`/sw/llmhub/vllm.sif`:

1. a GPU smoke test on an A100 node;
2. a **two-node** NCCL test that confirms the CXI provider and the OFI plugin
   were actually selected — a silent fallback to sockets passes a naive test;
3. an inference launch through LLMHub.

Promotion writes to `/sw/llmhub` and is done as `svcdeltallmhub` under
`/sw/admin/scripts/impersonate`, which is interactive. Record the promoted
image's sha256 beside it.

## Rebuild note

The base is a pinned tag and the plugin's source a pinned tarball. But other
inputs still float:
- `%post` installs `ray[default,cgraph]==2.58.0` from PyPI.
- It installs `libhwloc-dev` from Ubuntu's archive, unpinned.
- The staged host libraries follow Delta's OS image.

So a rebuild is a new artifact: validate it as one.
