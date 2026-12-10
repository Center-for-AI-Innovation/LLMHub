import uuid
from datetime import datetime

from sqlalchemy import JSON, Column, DateTime, Enum, String
from sqlalchemy.dialects.postgresql import UUID

from app.repositories.base import Base


class ModelDeployment(Base):
    """Model deployment database model."""

    __tablename__ = "ModelDeployment"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    modelId = Column(
        String, nullable=False
    )  # References AvailableModel.id (model name)
    modelName = Column(String, nullable=False)
    slurmJobId = Column(String, nullable=False)
    status = Column(
        Enum(
            "downloading",
            "pending",
            "launching",
            "ready",
            "running",
            "failed",
            "shutdown",
            "completed",
            name="deployment_status",
        ),
        nullable=False,
        default="pending",
    )
    userId = Column(UUID(as_uuid=True), nullable=False)
    createdAt = Column(DateTime, nullable=False, default=datetime.utcnow)
    updatedAt = Column(
        DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow
    )
    endpointUrl = Column(String, nullable=True)
    # vLLM's key for this deployment. Never returned by the API: only the
    # frontend proxy reads it, to authenticate the requests it forwards.
    vllmApiKey = Column(String, nullable=True)
    proxyUrl = Column(String, nullable=True)
    errorMessage = Column(String, nullable=True)
    resourceAllocation = Column(JSON, nullable=True)
    # Hub commit of the weights the job was submitted with; None when unknown
    # (weights staged by hand, or not served from the model cache or store).
    weightsRevision = Column(String, nullable=True)
    expiresAt = Column("expiresAt", DateTime, nullable=True)
