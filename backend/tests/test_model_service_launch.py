from uuid import UUID

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.models.available_model import AvailableModel
from app.models.model_deployment import ModelDeployment
from app.schemas.model_deployment import ModelDeploymentCreate
from app.services.model_service import NO_SLURM_JOB_YET, ModelService
from app.utils.launch_layout import Layout, requests_layout


class FakeQuery:
    def filter(self, *args, **kwargs):
        return self

    def first(self):
        return None


class FakeDbSession:
    def __init__(self):
        self.added = []

    def add(self, obj):
        self.added.append(obj)

    def commit(self):
        return None

    def refresh(self, obj):
        return None

    def query(self, *args, **kwargs):
        return FakeQuery()


class FakeLLMClient:
    def __init__(self):
        self.calls = []
        self.models = ["Qwen3-8B", "Gated-7B"]

    def list_available_models(self):
        return {"success": True, "models": self.models}

    def resolve_launch_layout(self, model_name, params):
        # As for a catalog entry the request's counts don't match.
        if not requests_layout(params):
            return None
        gpus = params.get("num_gpus") or 1
        nodes = params.get("num_nodes") or 1
        return Layout(gpus, nodes, gpus, nodes, from_catalog=False)

    def launch_model(
        self,
        model_name,
        enable_cloudflare_tunnel=False,
        cluster_username=None,
        deployment_api_key=None,
        layout=None,
        **params,
    ):
        self.calls.append(
            {
                "model_name": model_name,
                "enable_cloudflare_tunnel": enable_cloudflare_tunnel,
                "cluster_username": cluster_username,
                "deployment_api_key": deployment_api_key,
                "layout": layout,
                "params": params,
            }
        )
        return {"success": True, "job_id": "12345", "slurm_job_id": "12345"}

    def get_model_details(self, model_name):
        # No catalog entry: the memory gate skips, as it does for a model
        # vec-inf cannot load.
        return {"success": False, "error": "not in test catalog"}


def test_launch_model_persists_cluster_username():
    db = FakeGatedDbSession(
        AvailableModel(id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B")
    )
    service = ModelService()
    fake_llm_client = FakeLLMClient()
    service.llm_client = fake_llm_client

    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        clusterUsername="alice",
        partition="gpuA40x4",
    )

    result = service.launch_model(db=db, deployment=deployment)

    assert fake_llm_client.calls[0]["cluster_username"] == "alice"
    assert db.added[0].resourceAllocation["cluster_username"] == "alice"
    assert result.slurmJobId == "12345"


class FakeGatedDbSession(FakeDbSession):
    """Like FakeDbSession, but `query().first()` returns a preset model."""

    def __init__(self, model):
        super().__init__()
        self._model = model

    def query(self, *args, **kwargs):
        model = self._model

        class _Query:
            def filter(self, *a, **k):
                return self

            def first(self):
                return model

        return _Query()


def test_launch_model_scopes_gated_weights_to_cluster_user(monkeypatch):
    gated_model = AvailableModel(
        id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B", gated="manual"
    )
    db = FakeGatedDbSession(gated_model)
    service = ModelService()
    fake_llm_client = FakeLLMClient()
    service.llm_client = fake_llm_client

    monkeypatch.setattr(
        "app.services.model_service.check_model_hf_access",
        lambda *a, **k: (True, None),
    )
    monkeypatch.setattr(
        "app.services.model_service.ensure_gated_model_weights_for_user",
        lambda cluster_username, model_name: f"/workspace/{cluster_username}/model-weights",
    )

    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        clusterUsername="alice",
        hf_token="valid-token",
    )

    result = service.launch_model(db=db, deployment=deployment)

    assert result.status == "pending"
    assert (
        fake_llm_client.calls[0]["params"]["model_weights_parent_dir"]
        == "/workspace/alice/model-weights"
    )
    assert "hf_model" not in fake_llm_client.calls[0]["params"]
    assert "valid-token" not in (fake_llm_client.calls[0]["params"].get("env") or "")


def test_launch_model_gated_weights_failure_fails_deployment(monkeypatch):
    gated_model = AvailableModel(
        id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B", gated="manual"
    )
    db = FakeGatedDbSession(gated_model)
    service = ModelService()
    service.llm_client = FakeLLMClient()

    monkeypatch.setattr(
        "app.services.model_service.check_model_hf_access",
        lambda *a, **k: (True, None),
    )

    def _boom(cluster_username, model_name):
        raise RuntimeError("model not found in the shared model store")

    monkeypatch.setattr(
        "app.services.model_service.ensure_gated_model_weights_for_user", _boom
    )

    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        clusterUsername="alice",
        hf_token="valid-token",
    )

    result = service.launch_model(db=db, deployment=deployment)

    assert result.status == "failed"
    assert "Failed to prepare gated model weights" in result.errorMessage


def test_launch_model_scopes_gated_weights_to_protected_store_when_direct(monkeypatch):
    """A gated model launched WITHOUT a cluster_username (direct/shared
    execution) must still avoid the world-readable default cache -- it
    should resolve to the protected MODEL_STORE_ROOT, not fall through to
    the infrastructure default model_weights_parent_dir."""
    gated_model = AvailableModel(
        id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B", gated="manual"
    )
    db = FakeGatedDbSession(gated_model)
    service = ModelService()
    fake_llm_client = FakeLLMClient()
    service.llm_client = fake_llm_client

    monkeypatch.setattr(
        "app.services.model_service.check_model_hf_access",
        lambda *a, **k: (True, None),
    )
    monkeypatch.setattr(
        "app.services.model_service.resolve_gated_model_store_dir",
        lambda model_name: "/protected/model-store",
    )

    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        hf_token="valid-token",
    )

    result = service.launch_model(db=db, deployment=deployment)

    assert result.status == "pending"
    assert (
        fake_llm_client.calls[0]["params"]["model_weights_parent_dir"]
        == "/protected/model-store"
    )
    assert "hf_model" not in fake_llm_client.calls[0]["params"]


def test_launch_model_direct_gated_store_failure_fails_deployment(monkeypatch):
    """If the gated model isn't pre-staged in the protected store, a direct
    launch must fail closed rather than silently fall back to the
    world-readable default cache."""
    gated_model = AvailableModel(
        id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B", gated="manual"
    )
    db = FakeGatedDbSession(gated_model)
    service = ModelService()
    service.llm_client = FakeLLMClient()

    monkeypatch.setattr(
        "app.services.model_service.check_model_hf_access",
        lambda *a, **k: (True, None),
    )

    def _boom(model_name):
        raise RuntimeError("model not found in the protected model store")

    monkeypatch.setattr(
        "app.services.model_service.resolve_gated_model_store_dir", _boom
    )

    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        hf_token="valid-token",
    )

    result = service.launch_model(db=db, deployment=deployment)

    assert result.status == "failed"
    assert "Failed to prepare gated model weights" in result.errorMessage


def test_deployment_create_trims_cluster_username():
    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        clusterUsername=" alice_13 ",
    )

    assert deployment.cluster_username == "alice_13"


def test_deployment_create_accepts_slurm_account():
    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        account=" bgns-delta-gpu ",
    )

    assert deployment.account == "bgns-delta-gpu"


def test_deployment_create_rejects_invalid_slurm_account():
    try:
        ModelDeploymentCreate(
            modelName="Qwen3-8B",
            userId="11111111-1111-1111-1111-111111111111",
            account="bad account",
        )
    except ValueError as exc:
        assert "account must be a valid Slurm account name" in str(exc)
    else:
        raise AssertionError("Expected invalid account to be rejected")


@pytest.mark.parametrize(
    "field,value",
    [
        ("partition", "gpuA40x4\nid > /tmp/pwned"),
        ("partition", "gpuA40x4 --output=/etc/cron.d/x"),
        ("qos", "normal\r--uid=0"),
        ("time", "00:30:00\x00"),
        ("resource_type", "a100 --account=other"),
        ("data_type", "auto;id"),
        ("modelName", "Qwen 3\r\nBcc: victim@example.com"),
        ("modelId", "Qwen3-8B$(id)"),
        ("modelId", "../../etc"),
        ("modelId", "Qwen3-8B\nid"),
        ("modelId", "Qwen/Qwen3-8B"),
    ],
)
def test_deployment_create_rejects_script_unsafe_values(field, value):
    fields = {
        "modelName": "Qwen3-8B",
        "userId": "11111111-1111-1111-1111-111111111111",
        field: value,
    }
    with pytest.raises(ValidationError, match=field):
        ModelDeploymentCreate(**fields)


def test_deployment_create_checks_defaulted_model_id():
    # With no modelId, modelName is launched, so it gets the modelId rules.
    with pytest.raises(ValidationError, match="modelId"):
        ModelDeploymentCreate(
            modelName="Qwen3-8B;id",
            userId="11111111-1111-1111-1111-111111111111",
        )


def test_deployment_create_allows_display_model_name():
    deployment = ModelDeploymentCreate(
        modelName="Gated Model (8B)",
        modelId="Gated-8B",
        userId="11111111-1111-1111-1111-111111111111",
    )

    assert deployment.modelName == "Gated Model (8B)"


def test_deployment_create_accepts_real_slurm_values():
    deployment = ModelDeploymentCreate(
        modelName="Llama-3.1-8B-Instruct",
        userId="11111111-1111-1111-1111-111111111111",
        partition="gpuA100x4-interactive",
        qos="",
        time="1-00:00:00",
        resource_type="nvidia_a100",
        data_type="bfloat16",
    )

    assert deployment.partition == "gpuA100x4-interactive"
    assert deployment.time == "1-00:00:00"


def test_deployment_create_rejects_invalid_cluster_username():
    try:
        ModelDeploymentCreate(
            modelName="Qwen3-8B",
            userId="11111111-1111-1111-1111-111111111111",
            clusterUsername="../alice",
        )
    except ValueError as exc:
        assert "clusterUsername must be a valid cluster login name" in str(exc)
    else:
        raise AssertionError("Expected invalid clusterUsername to be rejected")


def test_launch_model_ignores_client_launch_inputs():
    model = AvailableModel(id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B")
    db = FakeGatedDbSession(model)
    service = ModelService()
    fake_llm_client = FakeLLMClient()
    service.llm_client = fake_llm_client

    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        hf_model="attacker/evil-repo",
        model_weights_parent_dir="/projects/modelcache/restricted",
        work_dir="/projects/modelcache/public/huggingface",
        vllm_args="--tokenizer=/projects/modelcache/restricted/Gated-7B",
    )

    service.launch_model(db=db, deployment=deployment)

    params = fake_llm_client.calls[0]["params"]
    assert params["hf_model"] == "Qwen/Qwen3-8B"
    assert "model_weights_parent_dir" not in params
    assert "work_dir" not in params
    assert "vllm_args" not in params


def test_launch_model_keeps_hf_token_out_of_public_launches():
    model = AvailableModel(id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B")
    db = FakeGatedDbSession(model)
    service = ModelService()
    fake_llm_client = FakeLLMClient()
    service.llm_client = fake_llm_client

    deployment = ModelDeploymentCreate(
        modelName="Qwen3-8B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
        hf_token="user-token",
    )

    service.launch_model(db=db, deployment=deployment)

    params = fake_llm_client.calls[0]["params"]
    assert "user-token" not in repr(params)


def test_launch_model_runs_the_access_checked_model_id():
    model = AvailableModel(id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B")
    db = FakeGatedDbSession(model)
    service = ModelService()
    fake_llm_client = FakeLLMClient()
    service.llm_client = fake_llm_client

    deployment = ModelDeploymentCreate(
        modelName="Gated-7B",
        modelId="Qwen3-8B",
        userId="11111111-1111-1111-1111-111111111111",
    )

    service.launch_model(db=db, deployment=deployment)

    assert fake_llm_client.calls[0]["model_name"] == "Qwen3-8B"


@pytest.fixture
def sql_db():
    """A real SQLite session with the real ORM models and the frontend migration's
    one-active-deployment-per-user index, so conditional updates and the
    "already running" conflict run as real SQL."""
    engine = create_engine("sqlite://")
    AvailableModel.__table__.create(engine)
    ModelDeployment.__table__.create(engine)
    with engine.begin() as conn:
        conn.execute(
            text(
                'CREATE UNIQUE INDEX "ModelDeployment_active_modelId_userId_unique" '
                'ON "ModelDeployment" ("modelId","userId") '
                "WHERE status IN ('pending', 'launching', 'ready', 'running')"
            )
        )
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


USER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"


def _catalog(db, model_id, repo_id, gated=None):
    db.add(
        AvailableModel(
            id=model_id,
            name=model_id,
            size="small",
            family="test",
            variant="",
            modelType="LLM",
            specs={},
            huggingfaceId=repo_id,
            gated=gated,
        )
    )
    db.commit()


def _service():
    service = ModelService()
    service.llm_client = FakeLLMClient()
    return service


@pytest.fixture
def current_models_yaml(monkeypatch, tmp_path):
    from app.config.config import settings
    from app.utils.llm_inference import LLMInferenceDirectClient

    path = tmp_path / "models.yaml"
    path.write_text("models:\n  Qwen3-8B: {}\n  Gated-7B: {}\n")
    monkeypatch.setattr(settings, "VEC_INF_MODEL_CONFIG", str(path))
    monkeypatch.setenv("VEC_INF_MODEL_CONFIG", str(path))
    return path, LLMInferenceDirectClient().list_available_models


@pytest.mark.parametrize("gated", [None, "manual"])
@pytest.mark.parametrize(
    "yaml_text,expected_error",
    [
        ("models:\n  OtherModel: {}\n", "no longer available"),
        ("models: {}\n", "no longer available"),
        ("models: [\n", "Unable to verify"),
    ],
)
def test_api_rejects_removed_model_with_deployment_history(
    monkeypatch, sql_db, current_models_yaml, gated, yaml_text, expected_error
):
    from fastapi import HTTPException

    from app.controllers import model_controller

    model_id = "Gated-7B" if gated else "Qwen3-8B"
    _catalog(sql_db, model_id, "org/model", gated=gated)
    history = ModelDeployment(
        modelId=model_id,
        modelName=model_id,
        userId=UUID(USER_ID),
        slurmJobId="123",
        status="completed",
    )
    sql_db.add(history)
    sql_db.commit()
    service = _service()
    path, list_models = current_models_yaml
    service.llm_client.list_available_models = list_models
    path.write_text(yaml_text)
    monkeypatch.setattr(model_controller, "model_service", service)

    def unexpected_call(*args, **kwargs):
        pytest.fail("Rejected models must not check HF, download, or allocate GPUs")

    for name in (
        "check_model_hf_access",
        "start_public_model_download",
        "start_gated_model_download",
        "ResourceService",
    ):
        monkeypatch.setattr(f"app.services.model_service.{name}", unexpected_call)

    with pytest.raises(HTTPException) as exc:
        model_controller.create_deployment(
            deployment=ModelDeploymentCreate(
                modelId=model_id, modelName="OtherModel", userId=USER_ID
            ),
            db=sql_db,
        )

    assert exc.value.status_code == 400
    assert expected_error in exc.value.detail
    assert service.llm_client.calls == []
    assert sql_db.get(AvailableModel, model_id) is not None
    sql_db.refresh(history)
    assert history.status == "completed"


@pytest.mark.parametrize("gated", [None, "manual"])
def test_model_removed_during_download_never_submits(
    monkeypatch, sql_db, current_models_yaml, gated
):
    model_id = "Gated-7B" if gated else "Qwen3-8B"
    _catalog(sql_db, model_id, "org/model", gated=gated)
    service = _service()
    path, list_models = current_models_yaml
    service.llm_client.list_available_models = list_models
    monkeypatch.setattr(
        "app.services.model_service.start_gated_model_download", lambda *a: True
    )
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, model_id)
    assert deployment.status == "downloading"

    path.write_text("models: {}\n")
    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "failed"
    assert "no longer available" in deployment.errorMessage
    assert service.llm_client.calls == []


def _launch_while_downloading(monkeypatch, db, service, model_id, **kwargs):
    monkeypatch.setattr(
        "app.services.model_service.start_public_model_download", lambda *a: True
    )
    monkeypatch.setattr(
        "app.services.model_service.start_gated_model_download", lambda *a: True
    )
    monkeypatch.setattr(
        "app.services.model_service.check_model_hf_access",
        lambda *a, **k: (True, None),
    )
    return service.launch_model(
        db=db,
        deployment=ModelDeploymentCreate(
            modelName=model_id, modelId=model_id, userId=USER_ID, **kwargs
        ),
    )


def _download_state(monkeypatch, state, error=None):
    monkeypatch.setattr(
        "app.services.model_service.public_model_download_state",
        lambda repo_id: (state, error),
    )
    monkeypatch.setattr(
        "app.services.model_service.gated_model_download_state",
        lambda model_name: (state, error),
    )


def test_launch_model_waits_for_a_gated_download(monkeypatch, sql_db):
    _catalog(sql_db, "Gated-7B", "org/gated", gated="manual")
    service = _service()
    started = []
    monkeypatch.setattr(
        "app.services.model_service.check_model_hf_access",
        lambda *a, **k: (True, None),
    )
    monkeypatch.setattr(
        "app.services.model_service.start_gated_model_download",
        lambda *args: started.append(args) or True,
    )

    result = service.launch_model(
        db=sql_db,
        deployment=ModelDeploymentCreate(
            modelName="Gated-7B",
            modelId="Gated-7B",
            userId=USER_ID,
            clusterUsername="alice",
            hf_token="valid-token",
        ),
    )

    assert started == [("Gated-7B", "org/gated", "valid-token")]
    assert result.status == "downloading"
    assert result.slurmJobId == NO_SLURM_JOB_YET
    assert result.errorMessage is None
    assert "valid-token" not in repr(result.resourceAllocation)
    assert service.llm_client.calls == []


def test_launch_model_waits_for_a_public_download(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()

    first = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")
    second = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")

    assert first.status == "downloading"
    # Clicking launch again while it downloads doesn't queue a second job.
    assert second.id == first.id
    assert sql_db.query(ModelDeployment).count() == 1
    assert service.llm_client.calls == []


def test_launch_model_fails_when_the_download_cannot_start(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()

    def refuse(repo_id):
        raise RuntimeError("Cannot read the model cache: denied")

    monkeypatch.setattr(
        "app.services.model_service.start_public_model_download", refuse
    )

    result = service.launch_model(
        db=sql_db,
        deployment=ModelDeploymentCreate(
            modelName="Qwen3-8B", modelId="Qwen3-8B", userId=USER_ID
        ),
    )

    assert result.status == "failed"
    assert result.errorMessage == "Cannot read the model cache: denied"


def test_downloading_deployment_launches_once_the_weights_arrive(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(
        monkeypatch, sql_db, service, "Qwen3-8B", clusterUsername="alice"
    )

    _download_state(monkeypatch, "downloading")
    service.advance_downloading_deployments(sql_db)
    assert service.llm_client.calls == []

    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "pending"
    assert deployment.slurmJobId == "12345"
    assert len(service.llm_client.calls) == 1
    call = service.llm_client.calls[0]
    assert call["model_name"] == "Qwen3-8B"
    assert call["params"]["hf_model"] == "Qwen/Qwen3-8B"
    assert call["cluster_username"] == "alice"


def test_fit_warning_survives_waiting_for_the_download(monkeypatch, sql_db):
    """The memory check runs at launch, before the download; the warning must
    still be on the deployment once its job is submitted."""
    from app.services.fit_estimator.validator import (
        ConfigValidation,
        _empty_breakdown,
    )

    verdict = ConfigValidation(
        valid=False,
        reason="Config exceeds A40 VRAM (over by 3.0 GiB)",
        per_gpu_breakdown=_empty_breakdown(),
    )
    monkeypatch.setattr(
        "app.services.model_service.check_launch_memory_gate_for_model",
        lambda *a, **k: verdict,
    )
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")
    assert deployment.status == "downloading"
    assert deployment.resourceAllocation["fitWarning"] == verdict.reason

    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "pending"
    assert deployment.resourceAllocation["fitWarning"] == verdict.reason


def test_downloaded_gated_model_launches_from_the_user_copy(monkeypatch, sql_db):
    _catalog(sql_db, "Gated-7B", "org/gated", gated="manual")
    service = _service()
    deployment = _launch_while_downloading(
        monkeypatch,
        sql_db,
        service,
        "Gated-7B",
        clusterUsername="alice",
        hf_token="valid-token",
    )
    monkeypatch.setattr(
        "app.services.model_service.ensure_gated_model_weights_for_user",
        lambda cluster_username, model_name: f"/workspace/{cluster_username}/weights",
    )

    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "pending"
    params = service.llm_client.calls[0]["params"]
    assert params["model_weights_parent_dir"] == "/workspace/alice/weights"
    assert "hf_model" not in params


def test_failed_download_fails_the_deployment(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")

    _download_state(monkeypatch, "failed", "401 Unauthorized")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "failed"
    assert "401 Unauthorized" in deployment.errorMessage
    assert service.llm_client.calls == []


def test_public_download_cut_short_by_a_restart_starts_again(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")
    restarted = []
    monkeypatch.setattr(
        "app.services.model_service.start_public_model_download",
        lambda repo_id: restarted.append(repo_id) or True,
    )

    _download_state(monkeypatch, "missing")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert restarted == ["Qwen/Qwen3-8B"]
    assert deployment.status == "downloading"


def test_gated_download_cut_short_by_a_restart_asks_for_a_relaunch(monkeypatch, sql_db):
    """The user's token is never stored, so the backend can't restart it."""
    _catalog(sql_db, "Gated-7B", "org/gated", gated="manual")
    service = _service()
    deployment = _launch_while_downloading(
        monkeypatch, sql_db, service, "Gated-7B", hf_token="valid-token"
    )

    _download_state(monkeypatch, "missing")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "failed"
    assert "Launch the model again" in deployment.errorMessage


def test_shutting_down_while_downloading_never_submits_a_job(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")

    # FakeLLMClient has no shutdown_model: calling it would raise.
    service.shutdown_deployment(sql_db, deployment.id)
    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "shutdown"
    assert service.llm_client.calls == []


def test_download_finishing_while_the_model_already_runs_fails_cleanly(
    monkeypatch, sql_db
):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")
    sql_db.add(
        ModelDeployment(
            modelId="Qwen3-8B",
            modelName="Qwen3-8B",
            userId=deployment.userId,
            slurmJobId="999",
            status="running",
        )
    )
    sql_db.commit()

    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "failed"
    assert "already running" in deployment.errorMessage
    assert service.llm_client.calls == []


def test_status_refresh_skips_deployments_without_a_job(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")

    # FakeLLMClient has no get_model_status: asking Slurm would raise.
    refreshed = service.update_deployment_status(sql_db, deployment.id)

    assert refreshed.status == "downloading"


def test_tunnel_lookup_uses_the_launched_model_id():
    from datetime import datetime
    from types import SimpleNamespace

    deployment = SimpleNamespace(
        status="launching",
        slurmJobId="12345",
        modelId="Qwen3-8B",
        modelName="Qwen 3 8B",
        createdAt=datetime.utcnow(),
        resourceAllocation={
            "enable_cloudflare_tunnel": True,
            "cluster_username": "alice",
        },
        errorMessage=None,
        endpointUrl=None,
        expiresAt=None,
        proxyUrl=None,
        updatedAt=None,
    )
    looked_up = []

    class FakeStatusClient:
        def get_model_status(self, slurm_job_id):
            return {"success": True, "status": "READY"}

        def get_tunnel_url(self, job_name, slurm_job_id, cluster_username=None):
            looked_up.append((job_name, slurm_job_id, cluster_username))
            return "https://example.trycloudflare.com"

    service = ModelService()
    service.llm_client = FakeStatusClient()
    service.get_deployment = lambda db, deployment_id: deployment

    service.update_deployment_status(FakeDbSession(), "deployment-1")

    assert looked_up == [("Qwen3-8B", "12345", "alice")]
    assert deployment.proxyUrl == "https://example.trycloudflare.com"


def test_launch_model_fails_closed_for_a_model_missing_from_the_catalog():
    """No catalog row means no repo id or gating status to check; vec-inf would
    still launch a gated model from models.yaml, so refuse instead."""
    service = ModelService()
    fake_llm_client = FakeLLMClient()
    service.llm_client = fake_llm_client

    result = service.launch_model(
        db=FakeDbSession(),
        deployment=ModelDeploymentCreate(
            modelName="Gated-7B",
            modelId="Gated-7B",
            userId="11111111-1111-1111-1111-111111111111",
        ),
    )

    assert fake_llm_client.calls == []
    assert result.status == "failed"
    assert "has not been synced" in result.errorMessage


def test_launch_model_survives_num_gpus_without_num_nodes(monkeypatch):
    """model_dump() emits num_nodes=None; num_gpus * None used to raise TypeError."""
    allocated = []

    class _Resources:
        def allocate_resources(self, db, resource_type, resource_name, count):
            allocated.append(count)
            return {"success": True}

        def release_resources(self, **kwargs):
            pass

    monkeypatch.setattr(
        "app.services.model_service.ResourceService", lambda: _Resources()
    )
    service = ModelService()
    service.llm_client = FakeLLMClient()

    result = service.launch_model(
        db=FakeGatedDbSession(
            AvailableModel(id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B")
        ),
        deployment=ModelDeploymentCreate(
            modelName="Qwen3-8B",
            modelId="Qwen3-8B",
            userId="11111111-1111-1111-1111-111111111111",
            num_gpus=2,
        ),
    )

    assert allocated == [2]
    assert result.slurmJobId == "12345"


# --- Memory gate (adapted from Ajay's #46 launch-path tests) ---------------


class FakeResourceService:
    def __init__(self):
        self.allocated = []
        self.released = []

    def allocate_resources(self, db, resource_type, resource_name, count):
        self.allocated.append(count)
        return {"success": True}

    def release_resources(self, db, resource_type, resource_name, count):
        self.released.append(count)


@pytest.fixture()
def resources(monkeypatch):
    fake = FakeResourceService()
    monkeypatch.setattr("app.services.model_service.ResourceService", lambda: fake)
    return fake


def _gate_service(monkeypatch, gate):
    service = ModelService()
    service.llm_client = FakeLLMClient()
    monkeypatch.setattr(
        "app.services.model_service.check_launch_memory_gate_for_model", gate
    )
    return service


def _qwen_db():
    return FakeGatedDbSession(
        AvailableModel(id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B")
    )


def _qwen_deployment(**overrides):
    payload = {
        "modelName": "Qwen3-8B",
        "modelId": "Qwen3-8B",
        "userId": "11111111-1111-1111-1111-111111111111",
        "num_gpus": 2,
        "partition": "gpuA40x4",
    }
    payload.update(overrides)
    return ModelDeploymentCreate(**payload)


def test_gate_warning_does_not_block_the_launch(monkeypatch, resources):
    """A config the memory check thinks won't fit still launches: the
    estimate is calibrated, not exact. The warning rides on the deployment."""
    from app.services.fit_estimator.validator import (
        ConfigValidation,
        _empty_breakdown,
    )

    verdict = ConfigValidation(
        valid=False,
        reason="Config exceeds A40 VRAM (over by 3.0 GiB)",
        per_gpu_breakdown=_empty_breakdown(),
    )
    service = _gate_service(monkeypatch, lambda *a, **k: verdict)

    result = service.launch_model(db=_qwen_db(), deployment=_qwen_deployment())

    assert resources.allocated == [2]
    assert len(service.llm_client.calls) == 1
    assert result.slurmJobId == "12345"
    assert result.errorMessage is None
    assert result.resourceAllocation["fitWarning"] == verdict.reason


def test_fit_warning_explains_a_later_job_failure():
    from types import SimpleNamespace

    from app.services.model_service import _job_failure_message

    warned = SimpleNamespace(
        resourceAllocation={"fitWarning": "Config exceeds A40 VRAM (over by 3.0 GiB)"}
    )
    message = _job_failure_message(warned, "Slurm job failed")
    assert message.startswith("Slurm job failed. This may be why:")
    assert message.endswith("Config exceeds A40 VRAM (over by 3.0 GiB)")

    # vLLM's own errors end in a period; don't double it.
    message = _job_failure_message(warned, "See the docs for more details.")
    assert message.startswith("See the docs for more details. This may be why:")

    for allocation in ({}, None, {"fitWarning": None}):
        quiet = SimpleNamespace(resourceAllocation=allocation)
        assert _job_failure_message(quiet, "Slurm job failed") == "Slurm job failed"


def test_gate_crash_fails_open(monkeypatch, resources):
    """An estimator bug must not take down launches."""

    def _boom(*_a, **_k):
        raise RuntimeError("estimator bug")

    service = _gate_service(monkeypatch, _boom)

    result = service.launch_model(db=_qwen_db(), deployment=_qwen_deployment())

    assert len(service.llm_client.calls) == 1
    assert resources.released == []
    assert result.slurmJobId == "12345"


def test_gate_sizes_the_launched_model_with_the_users_token(monkeypatch, resources):
    """The gate sees the access-checked modelId, the server's hf_model and the
    user's own token -- never the client's modelName or hf_model."""
    seen = {}

    def _gate(model_name, _details, **kwargs):
        seen.update(kwargs, model_name=model_name)
        return None

    model = AvailableModel(id="Qwen3-8B", huggingfaceId="Qwen/Qwen3-8B")
    service = _gate_service(monkeypatch, _gate)

    service.launch_model(
        db=FakeGatedDbSession(model),
        deployment=_qwen_deployment(
            modelName="Gated-7B",
            hf_model="attacker/tiny-repo",
            hf_token="user-token",
            max_model_len=8192,
            max_num_seqs=16,
        ),
    )

    assert seen == {
        "model_name": "Qwen3-8B",
        "hf_model": "Qwen/Qwen3-8B",
        "partition": "gpuA40x4",
        "resource_type": None,
        "max_model_len": 8192,
        # The launch's layout (#199): num_gpus=2 on one node.
        "tensor_parallel_size": 2,
        "num_nodes": 1,
        "max_num_seqs": 16,
        "hf_token": "user-token",
    }


def test_each_launch_gets_its_own_vllm_key(monkeypatch, sql_db):
    """The key the job is started with is the one stored for the proxy, and
    it never lands in resourceAllocation, which the API returns to users."""
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    monkeypatch.setattr(
        "app.services.model_service.start_public_model_download", lambda *a: False
    )
    service = _service()

    first = service.launch_model(
        db=sql_db,
        deployment=ModelDeploymentCreate(
            modelName="Qwen3-8B", modelId="Qwen3-8B", userId=USER_ID
        ),
    )
    first_key = service.llm_client.calls[0]["deployment_api_key"]
    assert first.status == "pending"
    first.status = "shutdown"
    sql_db.commit()
    second = service.launch_model(
        db=sql_db,
        deployment=ModelDeploymentCreate(
            modelName="Qwen3-8B", modelId="Qwen3-8B", userId=USER_ID
        ),
    )
    second_key = service.llm_client.calls[1]["deployment_api_key"]

    assert second.status == "pending"
    assert len(first_key) >= 32
    assert first.vllmApiKey == first_key
    assert second.vllmApiKey == second_key != first_key
    for deployment in (first, second):
        assert deployment.vllmApiKey not in repr(deployment.resourceAllocation)
    assert "deployment_api_key" not in service.llm_client.calls[0]["params"]


def test_downloading_deployment_submits_with_the_key_it_was_given(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")
    key = deployment.vllmApiKey
    assert key

    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "pending"
    assert service.llm_client.calls[0]["deployment_api_key"] == key
    assert deployment.vllmApiKey == key


def test_downloading_row_from_before_keys_gets_one_at_submission(monkeypatch, sql_db):
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(monkeypatch, sql_db, service, "Qwen3-8B")
    deployment.vllmApiKey = None
    sql_db.commit()

    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    key = service.llm_client.calls[0]["deployment_api_key"]
    assert key
    assert deployment.vllmApiKey == key


def test_a_layout_without_a_vec_inf_config_fails_before_any_download(
    monkeypatch, sql_db
):
    """#199: the layout is resolved once, at the request; a model vec-inf has no
    config for fails there, recorded, instead of after the download."""
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    downloads = []
    monkeypatch.setattr(
        "app.services.model_service.start_public_model_download",
        lambda repo_id: downloads.append(repo_id) or True,
    )
    monkeypatch.setattr(
        "app.services.model_service.check_model_hf_access",
        lambda *a, **k: (True, None),
    )

    def no_config(model_name, params):
        raise RuntimeError(f"No vec-inf config for {model_name}: unknown model")

    service.llm_client.resolve_launch_layout = no_config

    result = service.launch_model(
        db=sql_db,
        deployment=ModelDeploymentCreate(
            modelName="Qwen3-8B", modelId="Qwen3-8B", userId=USER_ID, num_gpus=2
        ),
    )

    assert result.status == "failed"
    assert result.errorMessage == "No vec-inf config for Qwen3-8B: unknown model"
    assert downloads == []
    assert service.llm_client.calls == []


@pytest.mark.parametrize(
    "record", [{"gpus_per_node": 2}, "2x1", {"tensor_parallel": 2, "extra": 1}]
)
def test_an_unreadable_recorded_layout_fails_the_deployment(
    monkeypatch, sql_db, record
):
    """#199: the row is claimed "launching" before its layout is read; a record
    that can't be read must fail it, not leave it claimed for good."""
    _catalog(sql_db, "Qwen3-8B", "Qwen/Qwen3-8B")
    service = _service()
    deployment = _launch_while_downloading(
        monkeypatch, sql_db, service, "Qwen3-8B", num_gpus=2
    )
    assert "launchLayout" in deployment.resourceAllocation
    deployment.resourceAllocation = {
        **deployment.resourceAllocation,
        "launchLayout": record,
    }
    sql_db.commit()

    _download_state(monkeypatch, "ready")
    service.advance_downloading_deployments(sql_db)

    sql_db.refresh(deployment)
    assert deployment.status == "failed"
    assert deployment.errorMessage.startswith(
        "The launch's recorded layout can't be read"
    )
    assert service.llm_client.calls == []
