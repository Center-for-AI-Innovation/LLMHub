import logging
import sys
from logging.handlers import SysLogHandler
from typing import Optional

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(name)s - %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)

# Create a logger
logger = logging.getLogger("llmhub-backend")


def get_logger(name: str) -> logging.Logger:
    """Get a logger with the given name."""
    return logging.getLogger(f"llmhub-backend.{name}")


class _SecurityEventsOnly(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        return record.getMessage().startswith("[security]")


def install_security_syslog(
    facility: Optional[str],
    tag: str = "llmhub",
    address: str = "/dev/log",
) -> Optional[SysLogHandler]:
    """Also send ``[security]`` log lines to the host's syslog.

    Off when ``facility`` is empty; a bad facility is logged and ignored. If
    syslog is unreachable, the handler retries on each event and never raises.
    """
    if not facility or not facility.strip():
        return None
    code = SysLogHandler.facility_names.get(facility.strip().lower())
    if code is None:
        logger.warning(
            "SECURITY_SYSLOG_FACILITY=%r is not a syslog facility; "
            "security events are not sent to syslog",
            facility,
        )
        return None
    try:
        handler = SysLogHandler(address=address, facility=code)
    except OSError as exc:
        logger.warning(
            "Cannot reach syslog at %s (%s); security events are not sent to syslog",
            address,
            exc,
        )
        return None
    handler.ident = f"{tag}: "
    handler.setLevel(logging.INFO)
    handler.addFilter(_SecurityEventsOnly())
    logging.getLogger().addHandler(handler)
    return handler
