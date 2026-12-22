# The judge's image for the docker runtime (a lab inside an enclave or another sbx sandbox, where sbx itself is
# not available). judge-image.sh builds it with the sandbox's own `claude` binary copied into the context.
FROM python:3.12-slim-bookworm
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright PIP_DISABLE_PIP_VERSION_CHECK=1
# Playwright's bundled driver needs libatomic1, which the slim image lacks.
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends libatomic1 >/dev/null \
 && pip install --no-cache-dir --root-user-action=ignore playwright \
 && playwright install --with-deps chromium-headless-shell \
 && rm -rf /var/lib/apt/lists/*
COPY claude /usr/local/bin/claude
RUN useradd -m -u 1000 judge && chmod 0755 /usr/local/bin/claude
USER judge
WORKDIR /judge
