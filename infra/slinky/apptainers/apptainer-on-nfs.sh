#!/bin/bash
# Slurm launches as root. Root Apptainer insists on a kernel squashfs mount,
# and this kernel cannot mount the vLLM SIF. Unprivileged Apptainer uses
# squashfuse, which works. Drop to coder for the real command.
set -euo pipefail

real=/usr/local/bin/apptainer
if [ ! -x "$real" ]; then
  echo "apptainer wrapper: $real not found" >&2
  exit 127
fi

# The launch script bind-mounts the shared cache onto /root/.cache.
# Dropping to coder makes Hugging Face use /home/coder/.cache instead,
# and that home directory inside the container is only a few dozen MB.
mkdir -p /shared/llmhub/cache/huggingface /shared/llmhub/cache/torch
cache_binds=(
  --bind /shared/llmhub/cache/huggingface:/home/coder/.cache/huggingface
  --bind /shared/llmhub/cache/torch:/home/coder/.cache/torch
)

# --bind is an exec/run/shell flag. It has to follow that subcommand.
args=("$@")
case "${args[0]:-}" in
  exec|run|shell)
    args=("${args[0]}" "${cache_binds[@]}" "${args[@]:1}")
    ;;
  *)
    args=("${cache_binds[@]}" "${args[@]}")
    ;;
esac

if [ "$(id -u)" -eq 0 ]; then
  exec runuser --preserve-environment -u coder -- "$real" "${args[@]}"
fi

exec "$real" "${args[@]}"
