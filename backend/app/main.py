"""
App entry point. Infrastructure is resolved first so VEC_INF_CONFIG_DIR is set
before any code (e.g. llm_inference) reads it at import time.
"""

import logging
import os

from app.config.config import settings
from app.config.logging import install_security_syslog
from app.utils.infrastructure import InfrastructureManager

install_security_syslog(settings.SECURITY_SYSLOG_FACILITY, settings.SECURITY_SYSLOG_TAG)

# Resolve infrastructure and set VEC_INF_CONFIG_DIR before router/service imports
_infra_manager = InfrastructureManager()
_infra_id = _infra_manager.detect_infrastructure()
_infra_config_path = _infra_manager.get_config_path(_infra_id)
_infra_config_path_abs = _infra_config_path.resolve()
_infra_config_str = str(_infra_config_path_abs)
# Persist the resolved config dir on Settings, then push into the process env
# for vec-inf / other libraries that only read os.environ. Force the absolute
# path so a relative .env value cannot linger in os.environ.
setattr(settings, "VEC_INF_CONFIG_DIR", _infra_config_str)
os.environ["VEC_INF_CONFIG_DIR"] = _infra_config_str
if settings.INFRASTRUCTURE is None and _infra_id:
    setattr(settings, "INFRASTRUCTURE", _infra_id)
settings.apply_vec_inf_environ()

_logger = logging.getLogger(__name__)
_logger.info(
    "Infrastructure: %s -> VEC_INF_CONFIG_DIR=%s",
    _infra_id,
    _infra_config_path_abs,
)

# If infrastructure-specific models.yaml is missing, fall back to shared config/models.yaml.
# This keeps infrastructure-specific environment.yaml while avoiding vec-inf default package models.
_infra_models_path = _infra_config_path_abs / "models.yaml"
_shared_models_path = (_infra_manager.config_dir / "models.yaml").resolve()
if not settings.VEC_INF_MODEL_CONFIG:
    if _infra_models_path.exists():
        _logger.info("Using infrastructure models config: %s", _infra_models_path)
    elif _shared_models_path.exists():
        _shared_models_str = str(_shared_models_path)
        setattr(settings, "MODEL_CONFIG_PATH", _shared_models_str)
        setattr(settings, "VEC_INF_MODEL_CONFIG", _shared_models_str)
        settings.apply_vec_inf_environ()
        _logger.info(
            "Infrastructure models config missing at %s; using shared models config: %s",
            _infra_models_path,
            _shared_models_path,
        )

# Fail fast on a broken fit-estimator hardware table. If this raised lazily
# inside the launch path instead, the gate's fail-open wrap would swallow it
# and EVERY launch would silently skip memory validation.
from app.services.fit_estimator.hardware import load_partitions  # noqa: E402

load_partitions()

from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402

from app.router import api_router  # noqa: E402
from app.services.background_service import background_service  # noqa: E402

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
)

# Set up CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API router
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.on_event("startup")
async def startup_event():
    """Start background services on application startup."""
    await background_service.start()


@app.on_event("shutdown")
async def shutdown_event():
    """Stop background services on application shutdown."""
    await background_service.stop()


@app.get("/")
def root():
    """Root endpoint."""
    return {"message": "Welcome to the AI Inference Backend API"}
