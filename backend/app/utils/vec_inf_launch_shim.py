import json
import os
import sys

from app.utils import launch_layout
from app.utils.launch_layout import Layout
from app.utils.llm_inference import LLMInferenceDirectClient


def main() -> int:
    if len(sys.argv) != 2:
        print(
            json.dumps(
                {
                    "success": False,
                    "error": "Expected a single payload-file-path argument",
                }
            )
        )
        return 1

    # The payload arrives as a file path, not inline: command-line arguments are
    # visible to any user on the host via ps/`/proc/<pid>/cmdline`. It no longer
    # carries the HF token, so this is defense in depth.
    payload_path = sys.argv[1]
    try:
        with open(payload_path, "r") as f:
            raw_payload = f.read()
    except OSError as exc:
        print(
            json.dumps(
                {"success": False, "error": f"Could not read payload file: {exc}"}
            )
        )
        return 1
    finally:
        try:
            os.remove(payload_path)
        except OSError:
            pass

    try:
        payload = json.loads(raw_payload)
    except json.JSONDecodeError as exc:
        print(json.dumps({"success": False, "error": f"Invalid JSON payload: {exc}"}))
        return 1

    if not isinstance(payload, dict):
        print(json.dumps({"success": False, "error": "Payload must be a JSON object"}))
        return 1

    model_name = payload.get("model_name")
    params = payload.get("params") or {}
    enable_cloudflare_tunnel = bool(payload.get("enable_cloudflare_tunnel", False))
    deployment_api_key = payload.get("deployment_api_key")

    if not isinstance(model_name, str) or not model_name.strip():
        print(json.dumps({"success": False, "error": "model_name is required"}))
        return 1
    if not isinstance(params, dict):
        print(json.dumps({"success": False, "error": "params must be a JSON object"}))
        return 1
    if deployment_api_key is not None and not isinstance(deployment_api_key, str):
        print(
            json.dumps(
                {"success": False, "error": "deployment_api_key must be a string"}
            )
        )
        return 1

    # The layout the backend resolved for this launch (#199); null when the
    # request set no GPU or node count and the catalog's stands.
    try:
        layout = Layout.from_record(payload.get("layout"))
    except TypeError as exc:
        print(json.dumps({"success": False, "error": f"Invalid layout: {exc}"}))
        return 1

    client = LLMInferenceDirectClient()
    if "layout" not in payload and launch_layout.requests_layout(params):
        # A backend from before #199 sends no layout: the deploy kit rebuilds
        # the shim before it restarts the backend, so resolve it here, as the
        # client did before.
        try:
            layout = launch_layout.resolve_layout(
                client.client.get_model_config(model_name), params
            )
        except Exception as exc:
            print(json.dumps({"success": False, "error": str(exc)}))
            return 1
    result = client.launch_model(
        model_name,
        enable_cloudflare_tunnel=enable_cloudflare_tunnel,
        deployment_api_key=deployment_api_key,
        layout=layout,
        **params,
    )
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
