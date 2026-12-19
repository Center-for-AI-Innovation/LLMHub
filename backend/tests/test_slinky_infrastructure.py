from pathlib import Path

import yaml

from app.config.config import settings
from app.utils.infrastructure import InfrastructureManager

SLINKY_DIR = (
    Path(__file__).resolve().parent.parent / "config" / "infrastructures" / "slinky"
)


def test_slinky_detected_from_env(monkeypatch):
    monkeypatch.setattr(settings, "INFRASTRUCTURE", "slinky")
    mgr = InfrastructureManager()
    assert mgr.get_infrastructure_from_env() == "slinky"
    assert mgr.detect_infrastructure() == "slinky"


def test_slinky_detected_from_hostname(monkeypatch):
    monkeypatch.setattr(settings, "INFRASTRUCTURE", None)
    monkeypatch.delenv("INFRASTRUCTURE", raising=False)
    monkeypatch.setattr("socket.gethostname", lambda: "slurm-rohan13-llmhub")
    mgr = InfrastructureManager()
    assert mgr.detect_infrastructure() == "slinky"


def test_slinky_environment_config_loads():
    mgr = InfrastructureManager()
    env = mgr.get_environment_config("slinky")
    assert env is not None
    assert env["paths"]["vllm_image_path"] == "/shared/llmhub/containers/vllm.sif"
    assert env["limits"]["max_num_nodes"] == 1
    assert env["default_args"]["partition"] == "gpu"
    assert env["default_args"]["resource_type"] == ""
    assert "/shared/llmhub/bin" in env["containerization"]["module_load_cmd"]
    assert "/shared/llmhub/vec-inf/find_port.sh" in (
        env["containerization"]["module_load_cmd"]
    )


def test_slinky_models_catalog_matches_environment_limits():
    env = yaml.safe_load((SLINKY_DIR / "environment.yaml").read_text())
    catalog = yaml.safe_load((SLINKY_DIR / "models.yaml").read_text())

    models = catalog["models"]
    assert len(models) > 0

    max_nodes = env["limits"]["max_num_nodes"]
    max_gpus = env["limits"]["max_gpus_per_node"]
    allowed_types = set(env["allowed_values"]["resource_type"])

    for name, cfg in models.items():
        assert cfg.get("num_nodes", 1) <= max_nodes, f"{name} exceeds max_num_nodes"
        assert (
            cfg.get("gpus_per_node", 1) <= max_gpus
        ), f"{name} exceeds max_gpus_per_node"
        assert (
            cfg.get("resource_type", "") in allowed_types
        ), f"{name} has disallowed resource_type"
