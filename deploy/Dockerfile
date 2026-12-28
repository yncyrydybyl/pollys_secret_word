# Polly's Secret Word Matrix widget - static nginx image.
#
# Built on-cluster (OpenShift BuildConfig, Docker strategy, binary source) from
# a staged context produced by deploy/deploy.sh:
#   build-context/{Dockerfile, nginx/, dist/}
# dist/ is apps/widget/dist built on the operator machine; nothing is compiled
# in-container. Same house pattern as the marcade widgets.

FROM docker.io/library/alpine:3.20 AS compress
RUN apk add --no-cache brotli gzip
COPY dist /src
# gzip siblings next to the originals (nginx gzip_static); brotli in a parallel
# tree so filenames keep their extension and MIME types stay right.
RUN set -eux; \
    mkdir -p /out/identity /out/br; \
    cp -a /src/. /out/identity/; \
    cd /out/identity; \
    find . -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' -o -name '*.wasm' \) -size +1k \
      | while read -r f; do \
          gzip -9 -k -f "$f"; \
          mkdir -p "/out/br/$(dirname "$f")"; \
          brotli -q 11 -f -o "/out/br/$f" "$f"; \
        done

FROM docker.io/nginxinc/nginx-unprivileged:1-alpine
# The official image runs envsubst over /etc/nginx/templates/*.template at
# start (only variables present in the environment are replaced, nginx's own
# $variables stay intact). Defaults below match deploy/helm/pollys-secret-word/values.yaml.
ENV POLLY_CONNECT_SRC="'self'" \
    POLLY_FRAME_ANCESTORS="'self' https://chat.blackpony.club https://app.element.io *" \
    NGINX_ENVSUBST_FILTER="^POLLY_"
USER root
RUN rm -f /etc/nginx/conf.d/default.conf && chown -R 101:0 /etc/nginx/conf.d && chmod -R g+rwX /etc/nginx/conf.d
USER 101
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=compress /out/identity /usr/share/nginx/html
COPY --from=compress /out/br       /usr/share/nginx/html-br
EXPOSE 8080
