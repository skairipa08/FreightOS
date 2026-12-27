FROM python:3.12-slim-trixie@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14 AS wheels
COPY infrastructure/valhalla/requirements.txt /tmp/valhalla-requirements.txt
RUN --mount=type=secret,id=build_ca \
    if [ -f /run/secrets/build_ca ]; then \
      cat /etc/ssl/certs/ca-certificates.crt /run/secrets/build_ca > /tmp/build-ca.pem; \
      export PIP_CERT=/tmp/build-ca.pem; \
    fi; \
    pip install --target=/opt/valhalla --no-cache-dir --require-hashes --only-binary=:all: -r /tmp/valhalla-requirements.txt \
    && rm -f /tmp/build-ca.pem /tmp/valhalla-requirements.txt

FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
RUN apt-get update && apt-get -y upgrade && apt-get install -y --no-install-recommends python3 osmium-tool ca-certificates && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libc6)" ge 2.39-0ubuntu8.14 && rm -rf /var/lib/apt/lists/*

COPY --from=wheels /opt/valhalla /opt/valhalla
ENV PYTHONPATH=/opt/valhalla
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    VALHALLA_DATA_ROOT=/data \
    VALHALLA_BIND_HOST=0.0.0.0 \
    VALHALLA_PORT=8077

RUN ln -s /usr/bin/python3 /usr/local/bin/python && groupadd -g 10001 valhalla \
    && useradd -u 10001 -g valhalla -m -s /usr/sbin/nologin valhalla \
    && mkdir -p /app /data \
    && chown -R valhalla:valhalla /app /data

WORKDIR /app
COPY infrastructure/valhalla/gateway.py /app/gateway.py
COPY infrastructure/valhalla/build_dataset.py /app/build_dataset.py
RUN chown -R valhalla:valhalla /app

USER valhalla
EXPOSE 8077

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python3 -c "import urllib.request,sys; r=urllib.request.urlopen('http://127.0.0.1:8077/health',timeout=3); sys.exit(0 if r.status==200 else 1)"

CMD ["python3", "/app/gateway.py", "/data"]
