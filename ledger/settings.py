import os
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
SECRET_KEY = (
    os.environ.get("IBOOK_SECRET") or (BASE / ".local/secret").read_text().strip()
)
ALLOWED_HOSTS = os.environ.get("IBOOK_HOSTS", "localhost,127.0.0.1").split(",")
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": "ibook",
        "USER": "ibook",
        "HOST": os.environ.get("IBOOK_DB_HOST", str(BASE / ".local/socket")),
        "PASSWORD": os.environ.get("IBOOK_DB_PASSWORD", ""),
    }
}
INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "ledger",
    "ledger.extras",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "ledger.urls"
WHITENOISE_ROOT = BASE / "dist"
TIME_ZONE = "Asia/Shanghai"
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = os.environ.get("IBOOK_HTTPS") == "1"
if os.environ.get("IBOOK_LAN_HTTP") == "1":
    CSRF_COOKIE_NAME = "ibook_lan_csrftoken"
    SESSION_COOKIE_NAME = "ibook_lan_sessionid"
LANGUAGE_CODE = "zh-hans"

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 12},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]
DATA_UPLOAD_MAX_MEMORY_SIZE = 32 * 1024 * 1024

# Dedicated web-only listener behind the OpenWrt TLS location.
OPENWRT_PREFIX = os.environ.get("IBOOK_OPENWRT_PREFIX") == "1"
if OPENWRT_PREFIX:
    FORCE_SCRIPT_NAME = "/ibookkeeping"
    SESSION_COOKIE_PATH = CSRF_COOKIE_PATH = FORCE_SCRIPT_NAME + "/"
    SESSION_COOKIE_NAME = "__Secure-ibook_sessionid"
    CSRF_COOKIE_NAME = "__Secure-ibook_csrftoken"
    SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
