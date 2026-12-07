#!/bin/bash
#SBATCH --job-name=build-vllm-sif
#SBATCH --partition=gpu
#SBATCH --account=dev
#SBATCH --qos=normal
#SBATCH --time=02:00:00
#SBATCH --nodes=1
#SBATCH --cpus-per-task=8
#SBATCH --mem=64G
#SBATCH --gres=gpu:1
#SBATCH --chdir=/shared/llmhub/work
#SBATCH --output=/shared/llmhub/logs/build_vllm_sif.%j.out
#SBATCH --error=/shared/llmhub/logs/build_vllm_sif.%j.err

# Build the vLLM SIF used by LLMHub on slurm-dev.
# Runs on gpu-0 with Apptainer 1.4.5 and user-namespace fakeroot enabled.
#
#   sbatch /shared/llmhub/src/infra/slinky/apptainers/build_vllm_sif.sbatch
#
# Optional overrides:
#   BASE_IMAGE=docker://vllm/vllm-openai:cu130-nightly sbatch ...
#   LOCAL_ROOT=/shared/llmhub/cache/apptainer-tmp sbatch ...

set -euo pipefail

if ! command -v apptainer >/dev/null 2>&1; then
  echo "apptainer is not on PATH on $(hostname). Install it on the Slurm worker image first." >&2
  exit 127
fi

DEF="${DEF:-/shared/llmhub/src/infra/slinky/apptainers/vllm.def}"
OUT="${OUT:-/shared/llmhub/containers/vllm.sif}"
BASE_IMAGE="${BASE_IMAGE:-}"
BUILD_ARGS="${APPTAINER_BUILD_ARGS:---fakeroot}"
CACHE="${APPTAINER_CACHEDIR:-/shared/llmhub/cache/apptainer}"
# Stage the unpacked rootfs and squashfs output on worker-local disk (/tmp)
# rather than /shared (NFS). /tmp is fast and spacious, though ephemeral if
# the GPU worker pod restarts; /shared is the persistent 200 Gi PVC where the
# OCI cache and final SIF are kept. /dev/shm on gpu-0 is 64M, too small to stage.
LOCAL_ROOT="${LOCAL_ROOT:-/tmp/apptainer-${USER}}"
TMP="${LOCAL_ROOT}/tmp"
STAGE="${LOCAL_ROOT}/vllm.sif"

mkdir -p "$(dirname "$OUT")" "$CACHE" "$TMP" /shared/llmhub/logs
export APPTAINER_CACHEDIR="$CACHE"
export APPTAINER_TMPDIR="$TMP"
# Same pitfall Delta hit: proot-wrapped mksquashfs can SIGSEGV on pull/build.
export APPTAINER_IGNORE_PROOT="${APPTAINER_IGNORE_PROOT:-1}"

echo "host=$(hostname) def=$DEF stage=$STAGE out=$OUT"
echo "apptainer=$(command -v apptainer) $($(command -v apptainer) --version 2>&1 | head -1)"
echo "disk before build:"
df -h "$TMP" "$(dirname "$OUT")"

# shellcheck disable=SC2086
if [ -n "$BASE_IMAGE" ]; then
  echo "building from override image: $BASE_IMAGE"
  apptainer build $BUILD_ARGS --force "$STAGE" "$BASE_IMAGE"
else
  echo "building from definition: $DEF"
  apptainer build $BUILD_ARGS --force "$STAGE" "$DEF"
fi

copy_sif() {
  rm -f "$OUT"
  cp -f "$STAGE" "$OUT"
}

if ! copy_sif; then
  echo "no space for $OUT on $(dirname "$OUT"); dropping the rebuildable OCI blob cache and retrying" >&2
  rm -rf "${CACHE}/cache/blob"
  copy_sif
fi
rm -f "$STAGE"

ls -lh "$OUT"
echo "Build complete: $OUT"
