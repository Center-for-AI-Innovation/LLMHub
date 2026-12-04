"""The Delta kit gives every launching account its own compile cache.

``TORCHINDUCTOR_CACHE_DIR`` must reach the job as a literal
``$HOME/.cache/torch_inductor``: ``$HOME`` expands on the compute node, where
vec-inf binds the account's ``<work_dir>/.vec-inf-cache`` at ``$HOME/.cache``.
No shared, writable compile cache may be bound. Checked on the scripts the
backend submits, single- and multinode, with each cluster's rendered config and
the kit's ``VEC_INF_ENV`` after the round trip through the backend's ``.env``.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from dotenv import dotenv_values
from multinode_helpers import kit_config, render_vec_inf_config

BACKEND = Path(__file__).resolve().parents[1]
PER_USER = '--env "TORCHINDUCTOR_CACHE_DIR=$HOME/.cache/torch_inductor"'
PER_USER_BIND = "/.vec-inf-cache:$HOME/.cache"


@pytest.mark.parametrize("cluster", ["delta", "deltaai"])
def test_env_file_round_trip_keeps_home_literal(cluster, tmp_path):
    value = kit_config(cluster)["LLMHUB_VEC_INF_ENV"]
    assert "TORCHINDUCTOR_CACHE_DIR=$HOME/.cache/torch_inductor" in value
    # As the kit's emit() writes the backend .env: printf '%s=%s\n'.
    env_file = tmp_path / ".env"
    env_file.write_text(f"VEC_INF_ENV={value}\n")
    assert dotenv_values(env_file)["VEC_INF_ENV"] == value


@pytest.fixture(scope="module", params=["delta", "deltaai"])
def scripts(request, tmp_path_factory):
    cluster = request.param
    kit = kit_config(cluster)
    work = tmp_path_factory.mktemp(f"compile-cache-{cluster}")
    config_dir = render_vec_inf_config(cluster, work / "vec-inf-config", work / "logs")
    out = work / "rendered.json"
    subprocess.run(
        [
            sys.executable,
            str(Path(__file__).with_name("multinode_render.py")),
            str(work / "run"),
            str(out),
        ],
        env={
            **os.environ,
            "VEC_INF_CONFIG_DIR": str(config_dir),
            "VEC_INF_ENV": kit["LLMHUB_VEC_INF_ENV"],
            "PYTHONPATH": str(BACKEND),
        },
        check=True,
        cwd=BACKEND,
        timeout=600,
    )
    rows = json.loads(out.read_text())
    return cluster, {
        (name, row["num_nodes"]): row["with"]["script"]
        for name, row in rows.items()
        if row["engine"] == "vllm" and "script" in row["with"]
    }


def test_every_vllm_launch_uses_a_per_user_compile_cache(scripts):
    cluster, by_entry = scripts
    single = [k for k in by_entry if k[1] == 1]
    multi = [k for k in by_entry if k[1] > 1]
    print(f"{cluster}: {len(single)} 1-node and {len(multi)} multinode scripts checked")
    assert single and multi, "nothing was checked"
    for key, script in by_entry.items():
        assert PER_USER in script, key
        assert PER_USER_BIND in script, key
        assert "/root/.cache/torch_inductor" not in script, key
        assert "public/torch_inductor" not in script, key
