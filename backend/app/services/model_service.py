import concurrent.futures
import secrets
import subprocess
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from uuid import UUID

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config.logging import get_logger
from app.models.available_model import AvailableModel
from app.models.model_deployment import ModelDeployment
from app.models.model_request import ModelRequest
from app.schemas.model_deployment import ModelDeploymentCreate, ModelDeploymentUpdate
from app.schemas.model_request import ModelRequestCreate, ModelRequestUpdate
from app.services.fit_estimator.concurrency import (
    VLLM_DEFAULT_MAX_NUM_SEQS,
    catalog_max_num_seqs,
    resolve_max_num_seqs,
)
from app.services.fit_estimator.launch_gate import check_launch_memory_gate_for_model
from app.services.resource_service import ResourceService
from app.utils.hf_auth import (
    check_model_hf_access,
    fetch_model_gating_status,
)
from app.utils.hf_family_orgs import resolve_hf_model
from app.utils.infrastructure import (
    get_vec_inf_log_base_dir,
    get_vec_inf_user_workspace_dir,
)
from app.utils.launch_layout import Layout, requests_layout
from app.utils.llm_inference import (
    LLMInferenceClient,
    ensure_gated_model_weights_for_user,
    gated_model_download_state,
    public_model_download_state,
    resolve_gated_model_store_dir,
    start_gated_model_download,
    start_public_model_download,
)

logger = get_logger("model_service")

# resourceAllocation key holding the memory check's warning for a launch it
# thinks won't fit; appended to the error if the job then fails.
FIT_WARNING_KEY = "fitWarning"
# resourceAllocation key holding the layout a launch resolved, for a request
# that set a GPU or node count, so its job is submitted with that same layout.
LAYOUT_KEY = "launchLayout"


def _log_deployment_status(
    deployment_id: UUID,
    slurm_job_id: Optional[str],
    status: str,
    previous_status: Optional[str] = None,
) -> None:
    if status == previous_status:
        return
    log = logger.warning if status == "failed" else logger.info
    log(
        "[security] event=deployment.status_changed deployment_id=%s "
        "slurm_job_id=%r previous_status=%r status=%r",
        deployment_id,
        slurm_job_id,
        previous_status,
        status,
    )


def _job_failure_message(deployment: ModelDeployment, message: str) -> str:
    """``message``, plus the launch's memory warning if it had one."""
    allocation = deployment.resourceAllocation
    warning = allocation.get(FIT_WARNING_KEY) if isinstance(allocation, dict) else None
    if not warning:
        return message
    return (
        f"{message.rstrip('.')}. This may be why: the memory check at launch estimated "
        f"the config would not fit. {warning}"
    )


def new_deployment_api_key() -> str:
    """A random key vLLM will require on every request to one deployment."""
    return secrets.token_urlsafe(32)


def _infer_model_family_from_model_name(model_name: str) -> str:
    """Legacy heuristic when ``models.yaml`` lookup is unavailable."""
    job = model_name.split("/")[-1] if "/" in model_name else model_name
    if "-" in job:
        return job.split("-", 1)[0]
    return job


TRANSIENT_STATUS_LOOKUP_WINDOW = timedelta(minutes=50)
DOWNLOADING_STATUS = "downloading"
# slurmJobId of a deployment whose job hasn't been submitted yet.
NO_SLURM_JOB_YET = "awaiting-download"
SLURM_FAILED_JOB_STATES = {
    "FAILED",
    "CANCELLED",
    "TIMEOUT",
    "NODE_FAIL",
    "PREEMPTED",
    "BOOT_FAIL",
    "DEADLINE",
    "OUT_OF_MEMORY",
    "REVOKED",
}
# Slurm states of a job that has ended: it holds no nodes and won't again.
SLURM_ENDED_JOB_STATES = SLURM_FAILED_JOB_STATES | {"COMPLETED"}
# How long a DELETE waits for sacct before cancelling without its answer.
SACCT_SHUTDOWN_TIMEOUT = 30
# scancel's words for a job that is already gone.
SCANCEL_JOB_GONE = ("invalid job id specified", "already completing or completed")


def _parse_slurm_time_to_timedelta(time_value: Any) -> Optional[timedelta]:
    """Parse Slurm time strings (e.g. HH:MM:SS, MM:SS, D-HH:MM:SS)."""
    if not isinstance(time_value, str):
        return None

    raw = time_value.strip()
    if not raw:
        return None

    try:
        days = 0
        clock = raw
        if "-" in raw:
            day_part, clock = raw.split("-", 1)
            days = int(day_part)

        parts = clock.split(":")
        if len(parts) == 3:
            hours, minutes, seconds = map(int, parts)
        elif len(parts) == 2:
            hours = 0
            minutes, seconds = map(int, parts)
        else:
            return None

        return timedelta(days=days, hours=hours, minutes=minutes, seconds=seconds)
    except (TypeError, ValueError):
        return None


class ModelService:
    """Service for model management."""

    def __init__(self):
        """Initialize the model service."""
        self.llm_client = LLMInferenceClient()
        # Maximum number of workers for parallel processing
        self.max_workers = 10

    # Model Request Functions
    def create_model_request(
        self, db: Session, request: ModelRequestCreate
    ) -> ModelRequest:
        """Create a new model request."""
        db_request = ModelRequest(
            userId=request.userId,
            name=request.name,
            email=request.email,
            department=request.department,
            modelType=request.modelType,
            purpose=request.purpose,
            startDate=request.startDate,
            endDate=request.endDate,
            resourceRequirements=request.resourceRequirements,
            status="pending",
        )
        db.add(db_request)
        db.commit()
        db.refresh(db_request)
        return db_request

    def get_model_request(
        self, db: Session, request_id: UUID
    ) -> Optional[ModelRequest]:
        """Get a model request by ID."""
        return db.query(ModelRequest).filter(ModelRequest.id == request_id).first()

    def get_model_requests(
        self,
        db: Session,
        user_id: Optional[UUID] = None,
        status: Optional[str] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[ModelRequest]:
        """Get model requests with optional filters."""
        query = db.query(ModelRequest)

        if user_id:
            query = query.filter(ModelRequest.userId == user_id)

        if status:
            query = query.filter(ModelRequest.status == status)

        return (
            query.order_by(ModelRequest.createdAt.desc())
            .offset(skip)
            .limit(limit)
            .all()
        )

    def update_model_request(
        self, db: Session, request_id: UUID, request_update: ModelRequestUpdate
    ) -> Optional[ModelRequest]:
        """Update a model request."""
        db_request = self.get_model_request(db, request_id)
        if not db_request:
            return None

        update_data = request_update.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            setattr(db_request, key, value)

        db_request.updatedAt = datetime.utcnow()
        db.commit()
        db.refresh(db_request)
        return db_request

    # Model Deployment Functions
    @staticmethod
    def _record_deployment(
        db: Session,
        deployment: ModelDeploymentCreate,
        model_id: str,
        resource_allocation: Dict[str, Any],
        status: str,
        slurm_job_id: str,
        error_message: Optional[str] = None,
        vllm_api_key: Optional[str] = None,
    ) -> ModelDeployment:
        db_deployment = ModelDeployment(
            modelId=model_id,
            modelName=deployment.modelName,
            userId=deployment.userId,
            slurmJobId=slurm_job_id,
            status=status,
            errorMessage=error_message,
            resourceAllocation=resource_allocation,
            vllmApiKey=vllm_api_key,
            # Expiration is set when deployment becomes ready, so queued time
            # does not consume model lifetime.
            expiresAt=None,
        )
        db.add(db_deployment)
        db.commit()
        db.refresh(db_deployment)
        _log_deployment_status(db_deployment.id, slurm_job_id, status)
        return db_deployment

    def _model_availability_error(self, model_id: str) -> Optional[str]:
        # Catalog rows referenced by deployment history survive YAML removal.
        # vec-inf can still launch them from an HF repo or cached weights.
        result = self.llm_client.list_available_models()
        if not result.get("success", False):
            return "Unable to verify the current model list. Try again later."
        if model_id not in result.get("models", []):
            return f"Model {model_id!r} is no longer available for deployment."
        return None

    def launch_model(
        self, db: Session, deployment: ModelDeploymentCreate
    ) -> ModelDeployment:
        """Launch a model and create a deployment record.

        When the weights still have to be downloaded, the deployment is recorded
        as ``downloading`` and ``advance_downloading_deployments`` submits its job
        once they are in. Raises ``LaunchRefused`` for a requested shape the
        cluster can't run, before anything is recorded or submitted.
        """
        # Extract parameters for the launch command (never persist hf_token on the deployment row).
        # Fields that pick the repo, weights or write location come from the server only.
        # vllm_args too: vec-inf writes them unquoted into the job script, and flags
        # like --tokenizer or --lora-modules could load weights the gate never checked.
        params = deployment.model_dump(
            exclude={
                "modelName",
                "modelId",
                "userId",
                "hf_token",
                "hf_model",
                "model_weights_parent_dir",
                "work_dir",
                "vllm_args",
            }
        )
        # Only the requesting user's own token authorizes a gated launch --
        # never fall back to a shared/service credential (that would let any
        # user inherit whatever gated repos the service account can see).
        hf_token = deployment.hf_token
        model_id = deployment.modelId or deployment.modelName

        # Get the enable_cloudflare_tunnel parameter
        enable_cloudflare_tunnel = params.pop("enable_cloudflare_tunnel", False)
        resource_allocation = {
            **params,
            "enable_cloudflare_tunnel": enable_cloudflare_tunnel,
        }

        def failed(message: str) -> ModelDeployment:
            return self._record_deployment(
                db,
                deployment,
                model_id,
                resource_allocation,
                status="failed",
                slurm_job_id="failed",
                error_message=message,
            )

        # Early Hugging Face access check (requested "fast exit")
        db_model = (
            db.query(AvailableModel).filter(AvailableModel.id == model_id).first()
        )
        # Fail closed: without a catalog row there is no repo id or gating status
        # to check, and vec-inf would still launch anything in models.yaml -- a
        # gated model included, from the default weights directory. This happens
        # before the first sync, while a sync is failing, or for a models.yaml
        # entry that hasn't synced yet.
        if db_model is None:
            return failed(
                f"Unknown model {model_id!r}; the model catalog has not been "
                "synced with it yet. Try again after the next sync."
            )
        availability_error = self._model_availability_error(model_id)
        if availability_error:
            return failed(availability_error)
        # The launch's layout, resolved once (#199): the memory gate sizes it and
        # the job launches with it, now or once its weights are in. A shape the
        # cluster can't run is refused here, before any download or job:
        # LaunchRefused, which the API answers with 422 and the reason.
        try:
            layout = self.llm_client.resolve_launch_layout(model_id, params)
        except RuntimeError as exc:
            return failed(str(exc))
        if layout is not None:
            resource_allocation[LAYOUT_KEY] = layout.to_record()

        hf_repo_id = db_model.huggingfaceId
        cached_gated = db_model.gated

        has_access, hf_err = check_model_hf_access(cached_gated, hf_repo_id, hf_token)
        if not has_access:
            logger.warning(
                "[security] event=deployment.model_access_denied user_id=%s model_id=%r",
                deployment.userId,
                model_id,
            )
            return failed(
                "Hugging Face model access denied or unavailable. "
                "For gated or private models, supply a valid hf_token with Hub access. "
                f"Details: {hf_err}"
            )

        # Memory check: warn, never block. The estimate is calibrated, not
        # exact, so a config it thinks won't fit still launches; the warning is
        # kept on the deployment and attached to the failure if the job dies.
        # It sizes what will actually launch: the access-checked model_id and
        # the server's hf_model, with the user's own token for gated metadata.
        # A check that cannot size the config returns None (logged), and a
        # crash in it must not affect the launch.
        try:
            gate = check_launch_memory_gate_for_model(
                model_id,
                self.llm_client.get_model_details,
                hf_model=hf_repo_id,
                partition=params.get("partition"),
                resource_type=params.get("resource_type"),
                max_model_len=params.get("max_model_len"),
                # The layout that launches; without one, the catalog's stands.
                tensor_parallel_size=None if layout is None else layout.tensor_parallel,
                num_nodes=None if layout is None else layout.num_nodes,
                max_num_seqs=params.get("max_num_seqs"),
                hf_token=hf_token,
            )
        except Exception:
            logger.exception(
                "Launch memory gate crashed for model=%s; skipping gate", model_id
            )
            gate = None
        if gate is not None and not gate.valid:
            logger.warning(
                "Launch memory check warns for model=%s: %s", model_id, gate.reason
            )
            resource_allocation[FIT_WARNING_KEY] = gate.reason

        # Every job's vLLM gets its own key; only LLMHub's proxy is told it.
        deployment_api_key = new_deployment_api_key()

        # Jobs can't download weights themselves: gated ones go to the protected
        # store with the user's token, public ones to the read-only shared cache.
        try:
            if cached_gated:
                downloading = start_gated_model_download(model_id, hf_repo_id, hf_token)
            else:
                downloading = start_public_model_download(hf_repo_id)
        except RuntimeError as exc:
            return failed(str(exc))
        if downloading:
            # A second click while the first is still downloading gets the same row.
            existing = (
                db.query(ModelDeployment)
                .filter(
                    ModelDeployment.modelId == model_id,
                    ModelDeployment.userId == deployment.userId,
                    ModelDeployment.status == DOWNLOADING_STATUS,
                )
                .first()
            )
            if existing is not None:
                return existing
            return self._record_deployment(
                db,
                deployment,
                model_id,
                resource_allocation,
                status=DOWNLOADING_STATUS,
                slurm_job_id=NO_SLURM_JOB_YET,
                vllm_api_key=deployment_api_key,
            )

        if hf_repo_id:
            params["hf_model"] = hf_repo_id
        slurm_job_id, error = self._submit_launch(
            db,
            model_id,
            bool(cached_gated),
            params,
            enable_cloudflare_tunnel,
            deployment.userId,
            deployment_api_key,
            layout,
        )
        if error:
            return failed(error)
        return self._record_deployment(
            db,
            deployment,
            model_id,
            resource_allocation,
            status="pending",
            slurm_job_id=slurm_job_id,
            vllm_api_key=deployment_api_key,
        )

    def _submit_launch(
        self,
        db: Session,
        model_id: str,
        gated: bool,
        params: Dict[str, Any],
        enable_cloudflare_tunnel: bool,
        user_id: Any,
        deployment_api_key: str,
        layout: Optional[Layout],
    ) -> Tuple[Optional[str], Optional[str]]:
        """Prepare weights, allocate GPUs and submit the job with ``layout``.

        Returns ``(slurm_job_id, None)``, or ``(None, error)`` with any GPUs
        released again.
        """
        params = dict(params)
        # A gated model must never fall back to the infrastructure-wide default
        # model_weights_parent_dir, which is typically world-readable -- anyone
        # with plain filesystem access could bypass this gate entirely otherwise.
        # Impersonated launches get a per-user hard-linked copy (the launched
        # process runs as that user); direct launches run as the service
        # account, which already has its own access to the protected store.
        if gated:
            cluster_username = params.get("cluster_username")
            try:
                if cluster_username:
                    weights_parent_dir = ensure_gated_model_weights_for_user(
                        cluster_username, model_id
                    )
                else:
                    weights_parent_dir = resolve_gated_model_store_dir(model_id)
            except RuntimeError as exc:
                return None, f"Failed to prepare gated model weights: {exc}"
            params["model_weights_parent_dir"] = str(weights_parent_dir)
            # vec-inf prefers these weights when it can see them, but with
            # hf_model set it falls back to the repo id, and so the shared HF
            # cache, when it can't. Without it the launch fails instead.
            params.pop("hf_model", None)

        # model_dump() always emits num_nodes (default None), so a dict-get
        # default never fires -- `or 1` does.
        num_gpus = params.get("num_gpus")
        total_gpus = num_gpus * (params.get("num_nodes") or 1) if num_gpus else 0
        resource_service = ResourceService()
        if total_gpus:
            # Note: We're using a generic "GPU" resource type here
            # In a real system, you might want to be more specific (e.g., "A100", "V100")
            allocation_result = resource_service.allocate_resources(
                db=db, resource_type="GPU", resource_name="default", count=total_gpus
            )
            if not allocation_result.get("success", False):
                return None, allocation_result.get(
                    "error", "Failed to allocate GPU resources"
                )
            logger.info(f"Allocated {total_gpus} GPU resources for model {model_id}")

        logger.info(
            "Launching model=%s user_id=%s partition=%s resource_type=%s num_nodes=%s num_gpus=%s time=%s",
            model_id,
            user_id,
            params.get("partition"),
            params.get("resource_type"),
            params.get("num_nodes"),
            params.get("num_gpus"),
            params.get("time"),
        )
        # Launch the access-checked model_id; modelName comes from the client and
        # would otherwise let a request pass the check on one model and run another.
        result = self.llm_client.launch_model(
            model_id,
            enable_cloudflare_tunnel=enable_cloudflare_tunnel,
            deployment_api_key=deployment_api_key,
            layout=layout,
            **params,
        )

        slurm_job_id: Optional[str] = None
        if not result.get("success", False):
            error = result.get("error", "Unknown error")
        else:
            # Extract the Slurm job ID from the result (support multiple keys)
            slurm_job_id = result.get("job_id") or result.get("slurm_job_id")
            # vec-inf sometimes emits a trailing "\nAccount:" due to environment prompts; sanitize
            if isinstance(slurm_job_id, str):
                slurm_job_id = slurm_job_id.strip()
                # Remove any trailing fragments after a newline
                if "\n" in slurm_job_id:
                    slurm_job_id = slurm_job_id.split("\n", 1)[0].strip()
            error = None if slurm_job_id else "Failed to get Slurm job ID"

        if error:
            if total_gpus:
                resource_service.release_resources(
                    db=db,
                    resource_type="GPU",
                    resource_name="default",
                    count=total_gpus,
                )
            return None, error
        return slurm_job_id, None

    def advance_downloading_deployments(self, db: Session) -> None:
        """Submit the jobs of ``downloading`` deployments whose weights are in."""
        waiting = (
            db.query(ModelDeployment)
            .filter(ModelDeployment.status == DOWNLOADING_STATUS)
            .all()
        )
        for db_deployment in waiting:
            try:
                self._advance_downloading_deployment(db, db_deployment)
            except Exception:
                db.rollback()
                logger.exception(
                    "Could not advance downloading deployment %s", db_deployment.id
                )

    def _advance_downloading_deployment(
        self, db: Session, db_deployment: ModelDeployment
    ) -> None:
        deployment_id = db_deployment.id

        def fail(message: str) -> None:
            previous_status = db_deployment.status
            db_deployment.status = "failed"
            db_deployment.slurmJobId = "failed"
            db_deployment.errorMessage = message
            db_deployment.updatedAt = datetime.utcnow()
            db.commit()
            _log_deployment_status(deployment_id, "failed", "failed", previous_status)

        model_id = db_deployment.modelId
        db_model = (
            db.query(AvailableModel).filter(AvailableModel.id == model_id).first()
        )
        if db_model is None:
            return fail(f"Model {model_id!r} is no longer in the model catalog.")
        availability_error = self._model_availability_error(model_id)
        if availability_error:
            return fail(availability_error)
        if db_model.gated:
            state, error = gated_model_download_state(model_id)
        else:
            state, error = public_model_download_state(db_model.huggingfaceId)

        if state == "downloading":
            return None
        if state == "failed":
            return fail(f"Downloading the model weights failed: {error}")
        if state == "missing":
            # A backend restart cut the download short. Gated downloads need the
            # user's token, which is never stored, so only public ones restart.
            if db_model.gated:
                return fail(
                    "The model download stopped before it finished. "
                    "Launch the model again."
                )
            try:
                start_public_model_download(db_model.huggingfaceId)
            except RuntimeError as exc:
                return fail(str(exc))
            return None

        # Claim the row first, so a shutdown meanwhile or a second worker wins
        # cleanly. "launching" is in the one-active-deployment-per-user index.
        try:
            claimed = (
                db.query(ModelDeployment)
                .filter(
                    ModelDeployment.id == db_deployment.id,
                    ModelDeployment.status == DOWNLOADING_STATUS,
                )
                .update(
                    {"status": "launching", "updatedAt": datetime.utcnow()},
                    synchronize_session=False,
                )
            )
            db.commit()
        except IntegrityError:
            db.rollback()
            return fail("This model is already running for this user.")
        if not claimed:
            return None
        db.refresh(db_deployment)
        _log_deployment_status(
            deployment_id, NO_SLURM_JOB_YET, "launching", DOWNLOADING_STATUS
        )

        params = dict(db_deployment.resourceAllocation or {})
        enable_cloudflare_tunnel = params.pop("enable_cloudflare_tunnel", False)
        # The layout resolved when the launch was requested, not re-resolved
        # against the catalog as it stands now (#199). A catalog layout
        # (from_catalog) adds no flags, so its TP/PP are the catalog's at submit.
        # The row is claimed: a record that can't be read must fail it, not
        # leave it "launching", which no sweep revisits.
        try:
            layout = Layout.from_record(params.pop(LAYOUT_KEY, None))
        except TypeError as exc:
            return fail(
                f"The launch's recorded layout can't be read ({exc}). "
                "Launch the model again."
            )
        if layout is None and requests_layout(params):
            # A row recorded before launches kept their layout.
            try:
                layout = self.llm_client.resolve_launch_layout(model_id, params)
            except (RuntimeError, ValueError) as exc:
                return fail(str(exc))
        if db_model.huggingfaceId:
            params["hf_model"] = db_model.huggingfaceId
        # Rows recorded before deployments had keys get one now.
        deployment_api_key = db_deployment.vllmApiKey or new_deployment_api_key()
        slurm_job_id, error = self._submit_launch(
            db,
            model_id,
            bool(db_model.gated),
            params,
            enable_cloudflare_tunnel,
            db_deployment.userId,
            deployment_api_key,
            layout,
        )
        if error:
            return fail(error)

        submitted = (
            db.query(ModelDeployment)
            .filter(
                ModelDeployment.id == db_deployment.id,
                ModelDeployment.status == "launching",
            )
            .update(
                {
                    "slurmJobId": slurm_job_id,
                    "status": "pending",
                    "vllmApiKey": deployment_api_key,
                    "updatedAt": datetime.utcnow(),
                },
                synchronize_session=False,
            )
        )
        db.commit()
        if not submitted:
            # Shut down while the job was being submitted: don't leave it running.
            logger.info(
                "Deployment %s was shut down during submission; cancelling job %s",
                db_deployment.id,
                slurm_job_id,
            )
            self.llm_client.shutdown_model(
                slurm_job_id, cluster_username=params.get("cluster_username")
            )
            self._release_gpus(db, db_deployment.id, params)
        else:
            _log_deployment_status(deployment_id, slurm_job_id, "pending", "launching")
        return None

    def get_deployment(
        self, db: Session, deployment_id: UUID
    ) -> Optional[ModelDeployment]:
        """Get a model deployment by ID."""
        return (
            db.query(ModelDeployment)
            .filter(ModelDeployment.id == deployment_id)
            .first()
        )

    def get_model_family(self, db: Session, model_id: str) -> Optional[str]:
        """Get the model family from the model id."""
        model = db.query(AvailableModel).filter(AvailableModel.id == model_id).first()
        return model.family if model is not None else None

    def get_deployment_by_job_id(
        self, db: Session, slurm_job_id: str
    ) -> Optional[ModelDeployment]:
        """Get a model deployment by Slurm job ID."""
        return (
            db.query(ModelDeployment)
            .filter(ModelDeployment.slurmJobId == slurm_job_id)
            .first()
        )

    def get_deployments(
        self,
        db: Session,
        user_id: Optional[UUID] = None,
        status: Optional[str] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[ModelDeployment]:
        """Get model deployments with optional filters."""
        logger.info(
            f"Getting deployments with user_id: {user_id}, status: {status}, skip: {skip}, limit: {limit}"
        )
        query = db.query(ModelDeployment)

        if user_id:
            query = query.filter(ModelDeployment.userId == user_id)

        if status:
            query = query.filter(ModelDeployment.status == status)

        deployments = (
            query.order_by(ModelDeployment.createdAt.desc())
            .offset(skip)
            .limit(limit)
            .all()
        )

        # Keep statuses fresh for UI lists. This avoids stale "failed" rows
        # when Slurm status calls had transient errors immediately after launch.
        for deployment in deployments:
            self.update_deployment_status(db=db, deployment_id=deployment.id)

        return deployments

    def update_deployment(
        self, db: Session, deployment_id: UUID, deployment_update: ModelDeploymentUpdate
    ) -> Optional[ModelDeployment]:
        """Update a model deployment."""
        db_deployment = self.get_deployment(db, deployment_id)
        if not db_deployment:
            return None

        update_data = deployment_update.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            setattr(db_deployment, key, value)

        db_deployment.updatedAt = datetime.utcnow()
        db.commit()
        db.refresh(db_deployment)
        return db_deployment

    def update_deployment_status(
        self, db: Session, deployment_id: UUID
    ) -> Optional[ModelDeployment]:
        """Update the status of a model deployment by checking with llm-inference."""
        db_deployment = self.get_deployment(db, deployment_id)
        if not db_deployment:
            return None
        # No Slurm job to ask about yet; advance_downloading_deployments moves it on.
        if db_deployment.slurmJobId == NO_SLURM_JOB_YET:
            return db_deployment

        # Skip if the deployment is already in a terminal state, except for
        # transient Slurm lookup failures that can recover shortly after launch.
        if db_deployment.status in ["shutdown", "completed"]:
            return db_deployment
        previous_status = db_deployment.status
        if db_deployment.status == "failed":
            err = (db_deployment.errorMessage or "").lower()
            transient_failure = (
                "invalid job id specified" in err
                or "slurm_load_jobs" in err
                or "permission denied" in err
                or "errno 13" in err
            )
            if not transient_failure:
                return db_deployment

            # Allow recovery for transient status lookup failures in a short window.
            age = datetime.utcnow() - db_deployment.createdAt
            if age > TRANSIENT_STATUS_LOOKUP_WINDOW:
                return db_deployment

            logger.info(
                "Retrying status refresh for transient failed deployment id=%s slurm_job_id=%s",
                deployment_id,
                db_deployment.slurmJobId,
            )

            # Move back to launching before retrying status checks.
            db_deployment.status = "launching"
            db_deployment.errorMessage = None
            db_deployment.updatedAt = datetime.utcnow()
            db.commit()
            db.refresh(db_deployment)
            _log_deployment_status(
                deployment_id,
                db_deployment.slurmJobId,
                db_deployment.status,
                previous_status,
            )
            previous_status = db_deployment.status

        # Get the current status from llm-inference
        result = self.llm_client.get_model_status(db_deployment.slurmJobId)

        if not result.get("success", False):
            err_msg = result.get("error", "Failed to get status")
            err_lower = str(err_msg).lower()
            age = datetime.utcnow() - db_deployment.createdAt
            transient_lookup = (
                "invalid job id specified" in err_lower
                or "slurm_load_jobs" in err_lower
                or "permission denied" in err_lower
                or "errno 13" in err_lower
            )

            if transient_lookup:
                slurm_state = self._get_slurm_state_from_sacct(db_deployment.slurmJobId)
                if slurm_state:
                    normalized_state = self._normalize_slurm_state(slurm_state)
                    if normalized_state == "COMPLETED":
                        db_deployment.status = "completed"
                        db_deployment.errorMessage = None
                    elif normalized_state in SLURM_FAILED_JOB_STATES:
                        db_deployment.status = "failed"
                        db_deployment.errorMessage = _job_failure_message(
                            db_deployment, f"Slurm job {slurm_state.lower()}"
                        )
                    elif normalized_state == "PENDING":
                        db_deployment.status = "pending"
                    elif normalized_state == "RUNNING":
                        db_deployment.status = "running"
                    else:
                        db_deployment.status = "launching"
                    db_deployment.updatedAt = datetime.utcnow()
                    db.commit()
                    db.refresh(db_deployment)
                    _log_deployment_status(
                        deployment_id,
                        db_deployment.slurmJobId,
                        db_deployment.status,
                        previous_status,
                    )
                    return db_deployment

            # Newly launched jobs can transiently fail status lookup while Slurm state
            # propagates. Keep them launching and retry on later polls.
            if transient_lookup and age <= TRANSIENT_STATUS_LOOKUP_WINDOW:
                db_deployment.status = "launching"
                db_deployment.errorMessage = None
            else:
                db_deployment.status = "failed"
                db_deployment.errorMessage = err_msg
            db_deployment.updatedAt = datetime.utcnow()
            db.commit()
            db.refresh(db_deployment)
            _log_deployment_status(
                deployment_id,
                db_deployment.slurmJobId,
                db_deployment.status,
                previous_status,
            )
            return db_deployment

        # Extract the status from the result
        status = (result.get("status") or "unknown").upper()
        job_state = result.get("job_state")

        # Map vec-inf server status -> our deployment status.
        if status == "READY":
            db_deployment.status = "ready"
            db_deployment.endpointUrl = result.get("endpoint_url")
            requested_time = None
            if isinstance(db_deployment.resourceAllocation, dict):
                requested_time = db_deployment.resourceAllocation.get("time")
            requested_duration = _parse_slurm_time_to_timedelta(requested_time)

            if requested_duration:
                now = datetime.utcnow()
                # Set TTL from ready time. Also repair stale pre-ready expirations.
                if db_deployment.expiresAt is None or db_deployment.expiresAt <= now:
                    db_deployment.expiresAt = now + requested_duration
                    logger.info(
                        "Set expiresAt=%s from ready time for deployment id=%s job=%s",
                        db_deployment.expiresAt,
                        db_deployment.id,
                        db_deployment.slurmJobId,
                    )
        elif status == "PENDING":
            db_deployment.status = "pending"
        elif status == "LAUNCHING":
            db_deployment.status = "launching"
        elif status == "RUNNING":
            db_deployment.status = "running"
        elif status == "FAILED":
            db_deployment.status = "failed"
            db_deployment.errorMessage = _job_failure_message(
                db_deployment, result.get("failed_reason") or "Job failed"
            )
        elif status == "SHUTDOWN":
            db_deployment.status = "shutdown"

        # If Slurm reports a terminal job state, prefer that terminal state.
        normalized_job_state = self._normalize_slurm_state(job_state)
        if normalized_job_state == "COMPLETED":
            db_deployment.status = "completed"
            db_deployment.errorMessage = None
        elif normalized_job_state in SLURM_FAILED_JOB_STATES:
            db_deployment.status = "failed"
            db_deployment.errorMessage = _job_failure_message(
                db_deployment,
                result.get("failed_reason")
                or f"Slurm job {normalized_job_state.lower()}",
            )

        # Try to get the tunnel URL if Cloudflare tunnel was enabled
        if (
            db_deployment.status == "ready"
            and db_deployment.resourceAllocation
            and db_deployment.resourceAllocation.get("enable_cloudflare_tunnel")
        ):
            # Jobs are launched (and so named) by modelId.
            job_name = (db_deployment.modelId or db_deployment.modelName).replace(
                "/", "-"
            )
            cluster_username = db_deployment.resourceAllocation.get("cluster_username")
            tunnel_url = self.llm_client.get_tunnel_url(
                job_name,
                db_deployment.slurmJobId,
                cluster_username=cluster_username,
            )
            if tunnel_url:
                db_deployment.proxyUrl = tunnel_url

        db_deployment.updatedAt = datetime.utcnow()
        db.commit()
        db.refresh(db_deployment)
        _log_deployment_status(
            deployment_id,
            db_deployment.slurmJobId,
            db_deployment.status,
            previous_status,
        )
        return db_deployment

    def _normalize_slurm_state(self, state: Any) -> str:
        """Normalize Slurm state strings (e.g., 'CANCELLED by 1234' -> 'CANCELLED')."""
        if not isinstance(state, str):
            return ""
        normalized = state.strip().upper()
        if not normalized:
            return ""
        # States may include suffixes/details such as '+', or "by <uid>".
        normalized = normalized.split("+", 1)[0].split(" ", 1)[0]
        return normalized

    def _get_slurm_state_from_sacct(
        self, slurm_job_id: str, timeout: Optional[float] = None
    ) -> Optional[str]:
        """Fallback lookup for terminal status when scontrol no longer has the job."""
        if not slurm_job_id:
            return None
        try:
            proc = subprocess.run(
                [
                    "sacct",
                    "-j",
                    str(slurm_job_id),
                    "--format=JobIDRaw,State",
                    "--noheader",
                    "-P",
                ],
                check=False,
                capture_output=True,
                text=True,
                timeout=timeout,
            )
            if proc.returncode != 0:
                return None
            for line in proc.stdout.splitlines():
                if not line.strip():
                    continue
                parts = line.split("|")
                if len(parts) < 2:
                    continue
                job_id_raw = parts[0].strip()
                state = parts[1].strip()
                # Prefer the top-level row for exact job id; skip .batch/.extern rows.
                if job_id_raw == str(slurm_job_id) and state:
                    return state
            return None
        except Exception as e:
            logger.warning(
                "sacct fallback status lookup failed for slurm_job_id=%s: %s",
                slurm_job_id,
                e,
            )
            return None

    def shutdown_deployment(
        self, db: Session, deployment_id: UUID
    ) -> Optional[ModelDeployment]:
        """Shutdown a model deployment."""
        db_deployment = self.get_deployment(db, deployment_id)
        if not db_deployment:
            return None

        # Skip if the deployment is already in a terminal state
        if db_deployment.status in ["shutdown", "completed"]:
            return db_deployment
        previous_status = db_deployment.status
        # A failed row can still have a live job: vec-inf reports FAILED from a
        # line in the job's log while Slurm runs it (#101). Its job is cancelled
        # like a running one unless sacct says it has ended. A launch that never
        # submitted stores "failed" or NO_SLURM_JOB_YET, not a job id.
        if db_deployment.status == "failed":
            job_id = str(db_deployment.slurmJobId or "")
            if not job_id.isdigit():
                return db_deployment
            state = self._get_slurm_state_from_sacct(
                job_id, timeout=SACCT_SHUTDOWN_TIMEOUT
            )
            if self._normalize_slurm_state(state) in SLURM_ENDED_JOB_STATES:
                return db_deployment
            if not state:
                # Cancelling an ended job does no harm; leaving a live one
                # holds its nodes to the time limit (#101).
                logger.warning(
                    "sacct gave no state for job %s of failed deployment %s; "
                    "cancelling it anyway",
                    job_id,
                    deployment_id,
                )

        # Still waiting on its weights: no job to cancel, no GPUs allocated.
        if db_deployment.slurmJobId == NO_SLURM_JOB_YET:
            db_deployment.status = "shutdown"
            db_deployment.errorMessage = None
            db_deployment.updatedAt = datetime.utcnow()
            db.commit()
            db.refresh(db_deployment)
            _log_deployment_status(
                deployment_id,
                db_deployment.slurmJobId,
                db_deployment.status,
                previous_status,
            )
            return db_deployment

        cluster_username = None
        if isinstance(db_deployment.resourceAllocation, dict):
            cluster_username = db_deployment.resourceAllocation.get("cluster_username")

        # Shutdown the model, impersonating the original cluster user if needed so
        shutdown_result = self.llm_client.shutdown_model(
            db_deployment.slurmJobId,
            cluster_username=cluster_username,
        )

        if not shutdown_result.get("success", False):
            logger.error(
                "Failed to shut down deployment %s (job %s): %s",
                deployment_id,
                db_deployment.slurmJobId,
                shutdown_result.get("error"),
            )
            logger.warning(
                "[security] event=deployment.stop_failed deployment_id=%s "
                "slurm_job_id=%r",
                deployment_id,
                db_deployment.slurmJobId,
            )
            error = shutdown_result.get("error") or "Failed to cancel Slurm job"
            # A failed row whose job had ended before sacct could say so: scancel
            # refuses it, and the row keeps why it failed. Any other failure,
            # here as for a running row, is recorded: the job may still run.
            if db_deployment.status == "failed" and any(
                gone in error.lower() for gone in SCANCEL_JOB_GONE
            ):
                return db_deployment
            db_deployment.errorMessage = error
            db_deployment.updatedAt = datetime.utcnow()
            db.commit()
            db.refresh(db_deployment)
            return db_deployment

        # Update the deployment status
        db_deployment.status = "shutdown"
        db_deployment.errorMessage = None
        db_deployment.updatedAt = datetime.utcnow()
        db.commit()
        db.refresh(db_deployment)
        _log_deployment_status(
            deployment_id,
            db_deployment.slurmJobId,
            db_deployment.status,
            previous_status,
        )

        self._release_gpus(db, deployment_id, db_deployment.resourceAllocation)
        return db_deployment

    @staticmethod
    def _release_gpus(
        db: Session, deployment_id: Any, resource_allocation: Optional[Dict[str, Any]]
    ) -> None:
        """Release the GPUs a deployment's launch allocated, if any."""
        if not resource_allocation:
            return
        num_gpus = resource_allocation.get("num_gpus")
        if not num_gpus:
            return
        total_gpus = num_gpus * (resource_allocation.get("num_nodes") or 1)
        release_result = ResourceService().release_resources(
            db=db,
            resource_type="GPU",
            resource_name="default",
            count=total_gpus,
        )
        if release_result.get("success", False):
            logger.info(
                f"Released {total_gpus} GPU resources from deployment {deployment_id}"
            )
        else:
            logger.error(
                f"Failed to release GPU resources from deployment {deployment_id}: {release_result.get('error')}"
            )

    def list_available_models(self) -> Dict[str, Any]:
        """List available models using llm-inference."""
        return self.llm_client.list_available_models()

    def get_model_details(self, model_name: str) -> Dict[str, Any]:
        """Get details of a specific model using llm-inference."""
        return self.llm_client.get_model_details(model_name)

    def get_deployment_metrics(
        self, deployment_id: UUID, db: Session
    ) -> Dict[str, Any]:
        """Get metrics for a model deployment."""
        db_deployment = self.get_deployment(db, deployment_id)
        if not db_deployment:
            return {"success": False, "error": "Deployment not found"}

        # Skip if the deployment is not ready
        if db_deployment.status != "ready":
            return {
                "success": False,
                "error": f"Deployment is not ready (status: {db_deployment.status})",
            }

        # Get the metrics from llm-inference
        return self.llm_client.get_model_metrics(db_deployment.slurmJobId)

    def get_deployment_logs(
        self, db: Session, deployment_id: UUID, tail: int = 100
    ) -> Dict[str, Any]:
        """Get logs for a model deployment from the Slurm log directory.

        Args:
            db: Database session
            deployment_id: ID of the deployment
            tail: Number of lines to return from the end (0 for all lines)

        Returns:
            Dictionary with success status, logs, and deployment info
        """
        db_deployment = self.get_deployment(db, deployment_id)
        if not db_deployment:
            return {"success": False, "error": "Deployment not found"}

        # Keep status fresh for log polling views (e.g., logs panel pill state).
        refreshed = self.update_deployment_status(db=db, deployment_id=deployment_id)
        if refreshed:
            db_deployment = refreshed

        cluster_username = None
        if isinstance(db_deployment.resourceAllocation, dict):
            cluster_username = db_deployment.resourceAllocation.get("cluster_username")

        log_base = (
            get_vec_inf_user_workspace_dir(cluster_username)
            or get_vec_inf_log_base_dir()
        )
        if not log_base:
            return {
                "success": False,
                "error": "Vec-inf log directory not configured",
                "deployment": {
                    "id": str(db_deployment.id),
                    "status": db_deployment.status,
                    "modelName": db_deployment.modelName,
                },
            }

        model_id = db_deployment.modelId
        slurm_job_id = db_deployment.slurmJobId

        model_family = self.get_model_family(db, model_id)
        # Raise error if model_family is None
        if not model_family:
            return {
                "success": False,
                "error": f"Model family not found for model {model_id}",
                "deployment": {
                    "id": str(db_deployment.id),
                    "status": db_deployment.status,
                    "modelName": db_deployment.modelName,
                },
            }
        job_dir = Path(log_base) / model_family / f"{model_id}.{slurm_job_id}"

        log_files = {
            "err": job_dir / f"{model_id}.{slurm_job_id}.err",
            "out": job_dir / f"{model_id}.{slurm_job_id}.out",
        }

        logs = {
            "stderr": [],
            "stdout": [],
        }

        # Read log files
        for log_type, file_path in log_files.items():
            try:
                if file_path.exists():
                    with open(file_path, "r") as f:
                        lines = f.readlines()
                        # Apply tail if specified
                        if tail > 0 and len(lines) > tail:
                            lines = lines[-tail:]
                        # Clean up lines
                        log_key = "stderr" if log_type == "err" else "stdout"
                        logs[log_key] = [line.rstrip("\n") for line in lines]
                else:
                    logger.debug(f"Log file not found: {file_path}")
            except Exception as e:
                logger.error(f"Error reading log file {file_path}: {e}")
                logs["stderr" if log_type == "err" else "stdout"] = [
                    f"Error reading log: {str(e)}"
                ]

        return {
            "success": True,
            "logs": logs,
            "deployment": {
                "id": str(db_deployment.id),
                "status": db_deployment.status,
                "modelName": db_deployment.modelName,
                "slurmJobId": db_deployment.slurmJobId,
                "errorMessage": db_deployment.errorMessage,
            },
            "logFiles": {
                "stderr": str(log_files["err"]),
                "stdout": str(log_files["out"]),
            },
        }

    def extend_deployment_expiration(
        self, db: Session, deployment_id: UUID, extension_hours: int
    ) -> Optional[ModelDeployment]:
        """Extend the expiration time of a deployment."""
        db_deployment = self.get_deployment(db, deployment_id)
        if not db_deployment:
            return None

        # Only allow extending active deployments
        if db_deployment.status not in ["launching", "running", "ready"]:
            logger.warning(
                f"Cannot extend deployment {deployment_id} with status {db_deployment.status}"
            )
            return db_deployment

        # Calculate new expiration time
        # If there's no existing expiration time, set it from now
        if not db_deployment.expiresAt:
            db_deployment.expiresAt = datetime.utcnow()

        # Add the extension hours
        db_deployment.expiresAt += timedelta(hours=extension_hours)

        # Update the deployment
        db_deployment.updatedAt = datetime.utcnow()
        db.commit()
        db.refresh(db_deployment)
        logger.info(
            "[security] event=deployment.expiration_extended deployment_id=%s "
            "slurm_job_id=%r expires_at=%s",
            deployment_id,
            db_deployment.slurmJobId,
            db_deployment.expiresAt,
        )

        return db_deployment

    def get_model_size(self, gpu_count: int) -> str:
        """Determine model size based on GPU count."""
        if gpu_count <= 1:
            return "Small"
        if gpu_count <= 2:
            return "Medium"
        return "Large"

    def format_model_name(self, model_id: str) -> str:
        """Format model name for display."""
        # Remove common prefixes and format nicely
        return " ".join(
            word.capitalize() for word in model_id.replace("-", " ").split()
        )

    def generate_model_description(
        self, name: str, family: str, context_length: int
    ) -> str:
        """Generate a description based on model name and specs."""
        descriptions = {
            "c4ai-command-r": "High-performance model optimized for academic research and analysis",
            "llama": "Open-source model suitable for various NLP tasks",
            "mistral": "Efficient open-source model with strong reasoning capabilities",
            "mixtral": "Mixture-of-experts model with advanced reasoning and instruction following",
            "phi": "Compact and efficient model with strong reasoning capabilities",
            "gemma": "Google's lightweight open model for various text generation tasks",
            "codellama": "Specialized model for code understanding and generation",
            "claude": "High-performance model optimized for academic research and analysis",
            "gpt": "Advanced model for language understanding and generation",
        }

        # Find the matching family prefix
        matching_family = None
        for key in descriptions:
            if key.lower() in family.lower() or key.lower() in name.lower():
                matching_family = key
                break

        if matching_family:
            return descriptions[matching_family]

        # Default description based on context length
        if context_length > 32000:
            return f"Advanced model with {context_length:,} token context window for complex tasks"
        elif context_length > 8000:
            return f"Versatile model with {context_length:,} token context for various applications"
        else:
            return "Efficient model optimized for performance and reliability"

    def get_detailed_models(self) -> List[Dict[str, Any]]:
        """Get detailed information about all available models."""
        result = self.llm_client.list_available_models()
        if not result.get("success", False):
            logger.error(
                f"Failed to get detailed models: {result.get('error', 'Unknown error')}"
            )
            return []

        # Get list of model names
        model_names = result.get("models", [])
        if not isinstance(model_names, list):
            logger.error(f"Expected list of model names, got {type(model_names)}")
            return []

        # Fetch detailed information for each model
        detailed_models = []
        for model_name in model_names:
            # Handle both string model names and dict/model objects
            if isinstance(model_name, str):
                # Fetch model details
                details_result = self.llm_client.get_model_details(model_name)
                if details_result.get("success", False):
                    model_config = details_result.get("details", {})
                    # Convert model config to expected format
                    # Handle both dict and object formats
                    if isinstance(model_config, dict):
                        model_dict = model_config
                    elif hasattr(model_config, "__dict__"):
                        # Object with __dict__, convert to dict
                        model_dict = model_config.__dict__.copy()
                    else:
                        # Try to access as attributes and convert to dict
                        model_dict = {}
                        for attr in [
                            "model_family",
                            "model_variant",
                            "model_type",
                            "gpus_per_node",
                            "num_gpus",
                            "num_nodes",
                            "vocab_size",
                            "hf_model",
                            "vllm_args",
                            "max_model_len",
                            "pipeline_parallelism",
                        ]:
                            if hasattr(model_config, attr):
                                model_dict[attr] = getattr(model_config, attr)

                    # Helper to get value from dict or object
                    def get_value(key, default=None):
                        if key in model_dict:
                            return model_dict[key]
                        if not isinstance(model_config, dict) and hasattr(
                            model_config, key
                        ):
                            return getattr(model_config, key)
                        return default

                    # Extract fields and normalize names
                    # Check if max_model_len and pipeline_parallelism are already extracted
                    max_model_len = get_value("max_model_len")
                    if not max_model_len:
                        max_model_len = self._extract_max_model_len(
                            model_dict, model_config
                        )

                    effective_max_num_seqs = resolve_max_num_seqs(
                        catalog_value=catalog_max_num_seqs(model_dict),
                    )

                    pipeline_parallelism = get_value("pipeline_parallelism")
                    if pipeline_parallelism is None:
                        pipeline_parallelism = self._extract_pipeline_parallelism(
                            model_dict, model_config
                        )

                    model_family_value = get_value("model_family", "")
                    model_data = {
                        "model_name": model_name,
                        "model_family": model_family_value,
                        "model_variant": get_value("model_variant", ""),
                        "model_type": get_value("model_type", "LLM"),
                        "num_gpus": get_value("gpus_per_node")
                        or get_value("num_gpus", 1),
                        "num_nodes": get_value("num_nodes", 1),
                        "max_model_len": max_model_len,
                        "max_num_seqs": effective_max_num_seqs,
                        "pipeline_parallelism": pipeline_parallelism,
                        "vocab_size": get_value("vocab_size"),
                        "huggingface_id": resolve_hf_model(
                            model_family_value, model_name, get_value("hf_model")
                        ),
                    }
                    detailed_models.append(model_data)
                else:
                    logger.warning(
                        f"Failed to get details for model {model_name}: {details_result.get('error', 'Unknown error')}"
                    )
            elif isinstance(model_name, dict):
                # Already a dict, use as-is
                detailed_models.append(model_name)
            else:
                logger.warning(f"Unexpected model format: {type(model_name)}")

        return detailed_models

    def _extract_max_model_len(
        self, model_dict: Dict[str, Any], model_config: Any = None
    ) -> int:
        """Extract max_model_len from vllm_args or model config."""
        # Check vllm_args
        vllm_args = model_dict.get("vllm_args", {})
        if not vllm_args and model_config and not isinstance(model_config, dict):
            vllm_args = getattr(model_config, "vllm_args", {})

        if isinstance(vllm_args, dict):
            max_len = vllm_args.get("--max-model-len")
            if max_len:
                return int(max_len)
        elif isinstance(vllm_args, str):
            # Parse from string format
            if "--max-model-len" in vllm_args:
                parts = vllm_args.split("--max-model-len")
                if len(parts) > 1:
                    try:
                        return int(parts[1].split()[0])
                    except (ValueError, IndexError):
                        pass

        # Check direct field
        max_len = model_dict.get("max_model_len")
        if max_len:
            return int(max_len)
        if model_config and not isinstance(model_config, dict):
            max_len = getattr(model_config, "max_model_len", None)
            if max_len:
                return int(max_len)

        return 4096

    def _extract_pipeline_parallelism(
        self, model_dict: Dict[str, Any], model_config: Any = None
    ) -> bool:
        """Extract pipeline_parallelism from vllm_args or model config."""
        # Check vllm_args
        vllm_args = model_dict.get("vllm_args", {})
        if not vllm_args and model_config and not isinstance(model_config, dict):
            vllm_args = getattr(model_config, "vllm_args", {})

        if isinstance(vllm_args, dict):
            pipeline_size = vllm_args.get("--pipeline-parallel-size")
            if pipeline_size:
                return int(pipeline_size) > 1
        elif isinstance(vllm_args, str):
            # Parse from string format
            if "--pipeline-parallel-size" in vllm_args:
                parts = vllm_args.split("--pipeline-parallel-size")
                if len(parts) > 1:
                    try:
                        return int(parts[1].split()[0]) > 1
                    except (ValueError, IndexError):
                        pass

        # Check direct field
        pipeline_parallelism = model_dict.get("pipeline_parallelism")
        if pipeline_parallelism is not None:
            return bool(pipeline_parallelism)
        if model_config and not isinstance(model_config, dict):
            pipeline_parallelism = getattr(model_config, "pipeline_parallelism", None)
            if pipeline_parallelism is not None:
                return bool(pipeline_parallelism)

        return False

    def _process_model(
        self,
        model_data: Dict[str, Any],
        existing_model: Optional[AvailableModel] = None,
    ) -> Dict[str, Any]:
        """Process a single model and prepare it for database operation.

        Args:
            model_data: The model data from vec-inf
            existing_model: The existing model from the database, if any

        Returns:
            A dictionary with the processed model data and operation status
        """
        model_id = model_data.get("model_name", "")
        if not model_id:
            return {"status": "skipped", "reason": "missing_id"}

        # Extract model information
        model_family = model_data.get("model_family", "")
        # Ensure variant is never NULL for the database NOT NULL constraint
        model_variant = model_data.get("model_variant") or ""
        model_type = model_data.get("model_type", "LLM")
        num_gpus = model_data.get("num_gpus", 1)
        num_nodes = model_data.get("num_nodes", 1)
        max_model_len = model_data.get("max_model_len", 4096)
        max_num_seqs = model_data.get("max_num_seqs", VLLM_DEFAULT_MAX_NUM_SEQS)
        pipeline_parallelism = model_data.get("pipeline_parallelism", False)
        vocab_size = model_data.get("vocab_size")
        huggingface_id = model_data.get("huggingface_id")

        # Refresh gating status from HF Hub. On failure, keep the cached DB
        # value for a model we've seen before; for a brand-new model with no
        # cache to fall back to, fail closed ("unknown" is truthy, so launches
        # require a token and get a real per-user Hub check) rather than
        # silently treating an unverified model as public.
        if huggingface_id:
            try:
                gated = fetch_model_gating_status(huggingface_id)
            except Exception as exc:
                logger.warning(
                    "Failed to fetch gating status for %s: %s", huggingface_id, exc
                )
                gated = existing_model.gated if existing_model else "unknown"
        else:
            gated = existing_model.gated if existing_model else None

        # Create model specs
        specs = {
            "gpus": num_gpus,
            "nodes": num_nodes,
            "contextLength": max_model_len,
            "maxNumSeqs": max_num_seqs,
            "parallelism": pipeline_parallelism,
        }

        # Determine model size
        model_size = self.get_model_size(num_gpus)

        # Common model attributes
        model_attrs = {
            "id": model_id,
            "name": self.format_model_name(model_id),
            "description": self.generate_model_description(
                model_id, model_family, max_model_len
            ),
            "status": "WARM",
            "size": model_size,
            "family": model_family,
            "variant": model_variant,
            "modelType": model_type,
            "specs": specs,
            "vocabSize": vocab_size,
            "huggingfaceId": huggingface_id,
            "gated": gated,
        }

        # Check if model exists and needs update
        if existing_model:
            # Check if model needs to be updated
            needs_update = (
                existing_model.family != model_family
                or existing_model.variant != model_variant
                or existing_model.modelType != model_type
                or existing_model.size != model_size
                or existing_model.vocabSize != vocab_size
                or existing_model.huggingfaceId != huggingface_id
                or existing_model.specs != specs
                or existing_model.gated != gated
            )

            if needs_update:
                return {"status": "update", "model_id": model_id, "attrs": model_attrs}
            else:
                return {"status": "unchanged", "model_id": model_id}
        else:
            return {"status": "create", "model_id": model_id, "attrs": model_attrs}

    def sync_available_models(self, db: Session) -> Dict[str, Any]:
        """Sync available models with the database using parallel processing."""
        try:
            # Get detailed model information
            models = self.get_detailed_models()

            if not models:
                return {"success": False, "error": "No models found"}

            # Get existing models from database
            existing_models = {
                model.id: model for model in db.query(AvailableModel).all()
            }

            # Track statistics
            added_count = 0
            updated_count = 0
            unchanged_count = 0
            removed_count = 0

            # Process models in parallel
            results = []
            with concurrent.futures.ThreadPoolExecutor(
                max_workers=self.max_workers
            ) as executor:
                # Submit all tasks
                future_to_model = {
                    executor.submit(
                        self._process_model,
                        model_data,
                        existing_models.get(model_data.get("model_name", "")),
                    ): model_data
                    for model_data in models
                }

                # Process results as they complete
                for future in concurrent.futures.as_completed(future_to_model):
                    try:
                        result = future.result()
                        results.append(result)
                    except Exception as exc:
                        model_data = future_to_model[future]
                        model_id = model_data.get("model_name", "unknown")
                        logger.error(f"Model {model_id} generated an exception: {exc}")

            # Apply database changes in a single transaction
            for result in results:
                status = result.get("status")

                if status == "create":
                    # Create new model
                    attrs = result.get("attrs", {})
                    db_model = AvailableModel(**attrs)
                    db.add(db_model)
                    added_count += 1

                elif status == "update":
                    # Update existing model
                    model_id = result.get("model_id")
                    attrs = result.get("attrs", {})

                    existing_model = existing_models[model_id]
                    for key, value in attrs.items():
                        setattr(existing_model, key, value)

                    existing_model.updatedAt = datetime.utcnow()
                    updated_count += 1

                elif status == "unchanged":
                    unchanged_count += 1

            # Remove models that are no longer in the current YAML
            synced_model_ids = {
                m.get("model_name") for m in models if m.get("model_name")
            }
            stale_ids = set(existing_models.keys()) - synced_model_ids
            # Check rows did not exist in ModelDeployment table to avoid orphaned rows
            if stale_ids:
                referenced_ids = {
                    row[0] for row in db.query(ModelDeployment.modelId).distinct().all()
                }
                stale_ids -= referenced_ids
            if stale_ids:
                db.execute(
                    delete(AvailableModel).where(AvailableModel.id.in_(stale_ids))
                )
                removed_count = len(stale_ids)
                logger.info(f"Removed {removed_count} stale models: {stale_ids}")

            # Commit changes
            db.commit()

            return {
                "success": True,
                "message": f"Successfully synced models: {added_count} added, {updated_count} updated, {unchanged_count} unchanged, {removed_count} removed",
                "count": len(models),
                "added": added_count,
                "updated": updated_count,
                "unchanged": unchanged_count,
                "removed": removed_count,
            }
        except Exception as e:
            db.rollback()
            logger.error(f"Error syncing models: {str(e)}")
            return {"success": False, "error": str(e)}
