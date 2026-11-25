from django.urls import path
from django.views.decorators.cache import never_cache
from .attachments import receipts
from . import profile
from .system_icons import system_icons
from .views import api, index
from .month import month_view
from .reimbursements import reimbursement_view
from ledger.extras.views import history

urlpatterns = [
    path("api/v1/profile/password", profile.password),
    path("api/v1/profile/avatar", profile.avatar),
    path("api/v1/profile/system-icons", system_icons, name="system-icons"),
    path("api/v1/history/<slug:kind>", history),
    path("api/v1/history/<slug:kind>/<slug:reference>", history),
    path("api/v1/books/<int:ident>/reimbursements", reimbursement_view),
    path("api/v1/books/<int:ident>/month", month_view),
    path("api/v1/receipts/<int:event>", never_cache(receipts)),
    path("api/v1/receipts/<int:event>/<slug:digest>", never_cache(receipts)),
    path("api/v1/<str:path>", api),
    path("", index),
]
