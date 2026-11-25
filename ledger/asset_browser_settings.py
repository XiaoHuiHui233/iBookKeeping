"""Persistent SQLite only for the loopback mobile browser regression."""
import os
from pathlib import Path
from .profile_test_settings import *  # noqa: F403

scratch = Path(os.environ["ASSET_BROWSER_SCRATCH"]).resolve()
if scratch.parent != BASE / ".local" or not scratch.name.startswith("asset-mobile."):
    raise ValueError("测试目录无效")
DATABASES = {"default": {"ENGINE":"django.db.backends.sqlite3", "NAME":scratch / "test.sqlite3"}}
WHITENOISE_ROOT = scratch / "site"
ALLOWED_HOSTS = ["127.0.0.1"]
