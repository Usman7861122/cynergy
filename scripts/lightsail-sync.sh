#!/usr/bin/env bash
# Runs on the Lightsail server (from cron). Copies the site from the S3 bucket
# "cynergy-website" into the web folder, so new deploys go live by themselves.
#
# Change DOCROOT if your web server uses another folder
# (Bitnami: /opt/bitnami/apache/htdocs or /opt/bitnami/nginx/html, Ubuntu nginx: /var/www/html).
set -euo pipefail

BUCKET="s3://cynergy-website"
DOCROOT="${DOCROOT:-/var/www/html}"
LOCK=/tmp/cynergy-sync.lock
LOG=/var/log/cynergy-sync.log

exec 9>"$LOCK"
flock -n 9 || exit 0   # a sync is already running

# Safety: never wipe the live site if the bucket is empty or unreachable.
aws s3 ls "$BUCKET/index.html" >/dev/null 2>&1 || { echo "$(date -Is) bucket has no index.html, skipped" >> "$LOG"; exit 0; }

OUT=$(aws s3 sync "$BUCKET" "$DOCROOT" --delete --only-show-errors 2>&1) || { echo "$(date -Is) FAILED: $OUT" >> "$LOG"; exit 1; }
[ -n "$OUT" ] && echo "$(date -Is) $OUT" >> "$LOG"
exit 0
