#!/usr/bin/env sh
# Generates .env with strong random secrets (never overwrites an existing .env).
set -e
cd "$(dirname "$0")/.."
[ -f .env ] && { echo ".env already exists - leaving it untouched."; exit 0; }
while IFS= read -r line; do
  case "$line" in
    *=CHANGE_ME) printf '%s=%s\n' "${line%%=*}" "$(openssl rand -hex 24)";;
    *) printf '%s\n' "$line";;
  esac
done < .env.example > .env
echo "Created .env with generated secrets. Keep it private."
