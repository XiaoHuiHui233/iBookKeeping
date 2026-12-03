ARG RUNTIME_IMAGE=ibookkeeping-runtime:pg16-py312-v1
ARG NODE_IMAGE=node:24-bookworm-slim
ARG PYTHON_IMAGE=python:3.12-slim-bookworm
FROM ${NODE_IMAGE} AS frontend
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY public public
COPY ui ui
COPY ledger/expense_categories.json ledger/expense_categories.json
COPY ledger/systemIcons.json ledger/systemIcons.json
COPY index.html tsconfig.json vite.config.ts ./
RUN npm run build
FROM ${PYTHON_IMAGE} AS generic
ARG VCS_REF
RUN test "${#VCS_REF}" -eq 40 && case "$VCS_REF" in *[!0123456789abcdef]*) exit 1 ;; esac
LABEL org.opencontainers.image.revision="${VCS_REF}"
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -r -u 10001 ibook
COPY --chown=ibook:ibook ledger ledger
COPY --from=frontend /app/ui/*Catalog.json ui/
COPY --from=frontend /app/ui/accountLogoSources.json /app/ui/presetLogoSources.json /app/ui/accountLogoCrops.json ui/
COPY --chown=ibook:ibook manage.py .
COPY --from=frontend --chown=ibook:ibook /app/dist dist
USER ibook
CMD ["gunicorn","ledger.wsgi","--bind","0.0.0.0:8000","--workers","2","--no-control-socket"]

FROM ${RUNTIME_IMAGE} AS release
ARG VCS_REF
RUN test "${#VCS_REF}" -eq 40 && case "$VCS_REF" in *[!0123456789abcdef]*) exit 1 ;; esac
LABEL org.opencontainers.image.revision="${VCS_REF}"
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONTZPATH=/usr/share/zoneinfo
WORKDIR /app
COPY ledger ledger
COPY manage.py .
COPY ui/*Catalog.json ui/
COPY ui/accountLogoSources.json ui/presetLogoSources.json ui/accountLogoCrops.json ui/
COPY dist dist
USER 0:0
RUN chmod -R a+rX /app/ledger /app/manage.py /app/ui /app/dist
USER 1000:1000
CMD ["python3.12","-m","gunicorn","ledger.wsgi","--bind","0.0.0.0:8000","--workers","2","--no-control-socket"]
