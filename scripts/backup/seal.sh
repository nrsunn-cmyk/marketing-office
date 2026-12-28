#!/usr/bin/env bash
# 백업 폴더를 암호 파일 하나로 묶어 외장 장치에 둔다(BACKUP-SEAL-01).
# 사용법: bash scripts/backup/seal.sh <백업 폴더> <보관 폴더>
#   암호는 .env.production.local 의 BACKUP_PASSPHRASE 에서 읽는다(다른 파일이면 ENV_FILE=경로). 화면·명령 인자에 남기지 않는다.
# 목록(manifest.json)과 맞는지, 다시 풀어 원본과 같은지 확인한 뒤에만 암호화되지 않은 백업 폴더를 지운다.
# 풀기: mkdir <새 폴더> && gpg -d <파일> | tar -xf - -C <새 폴더>
set -euo pipefail

src=${1:-} dest=${2:-}
[ -n "$src" ] && [ -n "$dest" ] || { echo "사용법: bash scripts/backup/seal.sh <백업 폴더> <보관 폴더>" >&2; exit 1; }
[ -f "$src/manifest.json" ] && [ -f "$src/data.sql" ] || { echo "완성된 백업 폴더가 아닙니다(manifest.json·data.sql 없음): $src" >&2; exit 1; }
[ -d "$dest" ] || { echo "보관 폴더가 없습니다. 외장 장치가 연결됐는지 확인하세요: $dest" >&2; exit 1; }
src=$(cd "$src" && pwd -P) dest=$(cd "$dest" && pwd -P)
[ -z "$(find "$src" -type l)" ] || { echo "백업 폴더 안에 다른 곳으로 연결된 폴더나 파일이 있어 멈춥니다: $src" >&2; exit 1; }
case "$dest/" in "$src"/*) echo "보관 폴더가 백업 폴더 안에 있습니다. 백업 폴더와 함께 지워지므로 멈춥니다." >&2; exit 1 ;; esac

pass=$(node --env-file="${ENV_FILE:-.env.production.local}" -p 'process.env.BACKUP_PASSPHRASE ?? ""')
[ ${#pass} -ge 12 ] || { echo "BACKUP_PASSPHRASE 가 없거나 12자보다 짧습니다." >&2; exit 1; }
(cd "$(dirname "$0")" && node check-files.mts "$(cygpath -m "$src" 2>/dev/null || echo "$src")") || exit 1

export GNUPGHOME
GNUPGHOME=$(mktemp -d)
out="$dest/nadaum-backup-$(date +%Y%m%d-%H%M%S).tar.gpg"
part="$out.$$.part"
[ ! -e "$out" ] && [ ! -e "$part" ] && [ ! -e "$src.sealed" ] || { echo "같은 이름의 파일이나 폴더가 이미 있어 멈춥니다: $out, $src.sealed" >&2; exit 1; }
trap 'gpgconf --kill all 2>/dev/null || true; rm -rf "$GNUPGHOME" "$part"' EXIT
crypt() { gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 3 "$@" 3<<<"$pass"; }

tar -C "$src" -cf - . | crypt --symmetric --cipher-algo AES256 -o "$part"
crypt --decrypt "$part" | tar -C "$src" -df - || { echo "다시 풀어 보니 원본과 다릅니다. 원본 폴더를 그대로 둡니다: $src" >&2; exit 1; }
mv -n "$part" "$out"
[ ! -e "$part" ] || { echo "그 사이 같은 이름의 암호 파일이 생겨 멈춥니다. 원본을 그대로 둡니다: $out" >&2; exit 1; }
# 원본 폴더 이름을 바꿔도 암호 파일이 그대로 있어야 지운다. 보관 폴더가 어떤 연결로든 원본 안에 있으면 여기서 걸린다.
mv "$src" "$src.sealed"
if [ ! -s "$out" ]; then
  mv "$src.sealed" "$src"
  echo "보관 폴더가 백업 폴더와 이어져 있습니다. 원본을 그대로 둡니다: $src" >&2
  exit 1
fi
rm -rf "$src.sealed"
echo "암호화 보관 완료: $out (암호화되지 않은 폴더는 지웠습니다)"

# 오래된 파일은 알려 주기만 한다. 지우는 것은 사람이 정한다.
old=$(find "$dest" -maxdepth 1 -name 'nadaum-backup-*.tar.gpg' -mtime +92)
[ -z "$old" ] || printf '3개월이 지난 백업(확인 뒤 직접 지우세요):\n%s\n' "$old"
