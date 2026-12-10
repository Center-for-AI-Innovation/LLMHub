import logging
import socket
import tempfile
from logging.handlers import SysLogHandler

import pytest

from app.config.logging import install_security_syslog


@pytest.fixture
def fake_syslog():
    # A short /tmp path: Unix socket paths are limited to ~108 characters.
    with tempfile.TemporaryDirectory(dir="/tmp") as tmp:
        path = f"{tmp}/log"
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        sock.bind(path)
        sock.settimeout(1)
        yield path, sock
        sock.close()


@pytest.fixture
def remove_handlers():
    added = []
    yield added
    for handler in added:
        logging.getLogger().removeHandler(handler)
        handler.close()


def _receive_all(sock):
    messages = []
    sock.settimeout(0.2)
    try:
        while True:
            messages.append(sock.recv(4096).decode())
    except socket.timeout:
        return messages


def test_sends_only_security_lines_with_facility_tag_and_level(
    fake_syslog, remove_handlers
):
    path, sock = fake_syslog
    handler = install_security_syslog("authpriv", "llmhub", address=path)
    remove_handlers.append(handler)

    log = logging.getLogger("llmhub-backend.test")
    log.info("model sync finished")
    log.warning("[security] event=deployment.launch_refused user_id=%s", "u1")

    messages = _receive_all(sock)
    assert len(messages) == 1
    authpriv_warning = SysLogHandler.LOG_AUTHPRIV << 3 | SysLogHandler.LOG_WARNING
    assert messages[0].startswith(
        f"<{authpriv_warning}>llmhub: [security] event=deployment.launch_refused"
    )


def test_off_without_a_facility():
    assert install_security_syslog(None) is None
    assert install_security_syslog("  ") is None


def test_bad_facility_is_ignored():
    assert install_security_syslog("not-a-facility") is None


def test_unreachable_syslog_never_breaks_logging(
    tmp_path, remove_handlers, monkeypatch
):
    monkeypatch.setattr(logging, "raiseExceptions", False)
    handler = install_security_syslog("authpriv", address=str(tmp_path / "missing"))
    remove_handlers.append(handler)
    logging.getLogger("llmhub-backend.test").warning("[security] event=x")
