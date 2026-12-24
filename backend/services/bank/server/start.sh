#!/bin/sh
# Starts or updates the bank on this server.
#   ./start.sh 203.0.113.10       first start: the server's public IP
#   ./start.sh bank.example.kz    or its own domain, already pointing here
#   ./start.sh                    later starts and updates
set -eu
cd "$(dirname "$0")"

random() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }

if [ ! -f .env ]; then
  site="${1:-}"
  [ -n "$site" ] || { echo "usage: ./start.sh <public IP or domain>" >&2; exit 1; }
  # sslip.io answers 203-0-113-10.sslip.io with 203.0.113.10: a certificate needs a name.
  case "$site" in *[!0-9.]*) ;; *) site="$(echo "$site" | tr . -).sslip.io" ;; esac
  umask 077
  cat > .env <<EOF
SITE=$site
ADMIN_EMAIL=admin@bank.kz
ADMIN_PASSWORD=$(random 12)
POSTGRES_PASSWORD=$(random 16)
JWT_SECRET=$(random 32)
BANK_JWT_SECRET=$(random 32)
EOF
elif [ -n "${1:-}" ]; then
  echo "already set up; to change the address, edit SITE in .env" >&2; exit 1
fi

docker load -q -i images.tar.gz
docker compose up -d --remove-orphans

site="$(sed -n 's/^SITE=//p' .env)"
i=0
until docker compose exec -T edge wget -q -O /dev/null http://bank:8080/readyz 2>/dev/null; do
  i=$((i + 1))
  [ "$i" -lt 60 ] || { echo "the bank did not start: docker compose logs bank" >&2; exit 1; }
  sleep 2
done
echo "The bank is running: https://$site"
echo "Check from a phone:  https://$site/readyz"
echo "Console sign-in is in .env (ADMIN_EMAIL, ADMIN_PASSWORD)"
