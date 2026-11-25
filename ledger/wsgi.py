import os
from django.conf import settings
from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "ledger.settings")
django_application = get_wsgi_application()


def application(environ, start_response):
    if settings.OPENWRT_PREFIX:
        # Only the TLS router may reach this dedicated listener.
        environ["wsgi.url_scheme"] = "https"
    return django_application(environ, start_response)
