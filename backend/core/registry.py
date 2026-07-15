"""Late-bound service registry.

`server.py` binds itself here after all helpers are defined; route modules
resolve helpers at call time with `registry.get("name")`. This removes the
`routes/* -> server.py` circular import while keeping `server.py` as the
single source of truth (and keeps `monkeypatch.setattr(server, ...)` working
in tests, since lookups are live `getattr`s on the bound module).
"""
from types import ModuleType
from typing import Any, Callable, Optional

_module: Optional[ModuleType] = None


def bind(module: ModuleType) -> None:
    global _module
    _module = module


def get(name: str) -> Callable[..., Any]:
    if _module is None:
        raise RuntimeError(f"Service '{name}' unavailable (server.py not loaded yet)")
    return getattr(_module, name)


def get_many(*names: str):
    return tuple(get(n) for n in names)
