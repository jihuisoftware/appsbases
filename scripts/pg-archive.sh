#!/usr/bin/env bash
set -euo pipefail
umask 077

usage() {
  echo "backup: PGDATABASE=source bash scripts/pg-archive.sh backup /path/to/new.dump" >&2
  echo "restore: bash scripts/pg-archive.sh restore /path/to/backup.dump new_database" >&2
  exit 2
}

case "${1:-}" in
  backup)
    [[ $# == 2 && -n "${PGDATABASE:-}" ]] || usage
    destination=$2
    if [[ -e "$destination" || -L "$destination" ]]; then
      echo "备份目标已存在 $destination" >&2
      exit 1
    fi
    directory=$(dirname -- "$destination")
    temporary=$(mktemp -- "$directory/.appsbases-dump.XXXXXXXX")
    trap 'rm -f -- "$temporary"' EXIT
    pg_dump --format=custom --no-owner --no-privileges --exclude-table-data=public.pet_exports --exclude-table-data=public.media_leases --file="$temporary"
    pg_restore --list "$temporary" >/dev/null
    # Link only after pg_dump has finished. An existing destination is preserved.
    python3 -c 'import os,sys; os.link(sys.argv[1], sys.argv[2])' "$temporary" "$destination"
    echo "备份完成 $destination"
    ;;
  restore)
    [[ $# == 3 && -f "$2" && "$3" =~ ^[a-z][a-z0-9_]{0,62}$ ]] || usage
    archive=$2
    target=$3
    pg_restore --list "$archive" >/dev/null
    createdb --template=template0 "$target"
    pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$target" "$archive"
    psql --no-psqlrc --set=ON_ERROR_STOP=1 --dbname="$target" \
      --command='TRUNCATE TABLE sessions, invitations' >/dev/null
    psql --no-psqlrc --set=ON_ERROR_STOP=1 --dbname="$target" >/dev/null <<'SQL'
DO $$
BEGIN
  IF to_regclass('public.hosted_runs') IS NOT NULL THEN
    UPDATE public.hosted_runs SET status='interrupted',revision=revision+1,finished_at=now() WHERE status='running';
  END IF;
END $$;
SQL
    echo "已恢复到新数据库 $target"
    ;;
  *) usage ;;
esac
