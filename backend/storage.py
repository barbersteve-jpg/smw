"""Emergent Object Storage helpers.

Thin wrapper around the platform's object-store integration. All uploads go
through this module so callers never have to touch the storage_key session
handling directly. Reads/writes go via `put_object` / `get_object`; a
FastAPI download endpoint proxies GETs to keep bytes off the frontend origin.
"""
from __future__ import annotations

import logging
import os
from typing import Tuple

import requests

logger = logging.getLogger(__name__)

APP_NAME = "smw-dispatch"

STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"

_storage_key: str | None = None


def init_storage(force: bool = False) -> str:
    """Mint (or return the cached) session storage_key. Cheap to call — cached."""
    global _storage_key
    if _storage_key and not force:
        return _storage_key
    key = os.environ.get("EMERGENT_LLM_KEY")
    if not key:
        raise RuntimeError("EMERGENT_LLM_KEY not configured")
    r = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": key}, timeout=30)
    r.raise_for_status()
    _storage_key = r.json()["storage_key"]
    return _storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    """Upload bytes. Returns the storage response including the canonical `path`."""
    key = init_storage()
    r = requests.put(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key, "Content-Type": content_type},
        data=data,
        timeout=120,
    )
    if r.status_code == 404:
        # storage_key went stale — re-mint once and retry
        key = init_storage(force=True)
        r = requests.put(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": key, "Content-Type": content_type},
            data=data,
            timeout=120,
        )
    r.raise_for_status()
    return r.json()


def get_object(path: str) -> Tuple[bytes, str]:
    """Download bytes. Returns (content, content_type)."""
    key = init_storage()
    r = requests.get(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key},
        timeout=60,
    )
    if r.status_code == 404:
        # storage_key stale — re-mint and retry (also covers legit 404 which will re-raise)
        key = init_storage(force=True)
        r = requests.get(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": key},
            timeout=60,
        )
    r.raise_for_status()
    return r.content, r.headers.get("Content-Type", "application/octet-stream")
