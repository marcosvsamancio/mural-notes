#!/usr/bin/env bash
# Backup dos dados do Mural, criptografado com senha (age). Não altera o banco.
set -euo pipefail
umask 077
REF=pkqhhrguvmvuszwkyakh
DEST="${1:-$HOME/Backups/mural}"

command -v age >/dev/null || { echo "Falta o 'age'. Instale com o gerenciador de pacotes."; exit 1; }
if ! docker info >/dev/null 2>&1; then
  command -v podman >/dev/null || { echo "Falta Docker ou Podman (o Supabase CLI precisa de um)."; exit 1; }
  systemctl --user start podman.socket
  export DOCKER_HOST="unix://${XDG_RUNTIME_DIR}/podman/podman.sock"
fi

mkdir -p "$DEST"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT   # o arquivo sem criptografia nunca fica no disco

npx --yes supabase@3.8.0 db dump --remote="$REF" --data-only --schema public,private -f "$tmp/dados.sql"
grep -q 'INSERT INTO\|^COPY ' "$tmp/dados.sql" || { echo "Backup vazio; nada foi salvo."; exit 1; }
# Na restauração, os gatilhos não podem rodar (mudariam datas e posições).
grep -q '^SET session_replication_role = replica;' "$tmp/dados.sql" ||
  sed -i '1i SET session_replication_role = replica;' "$tmp/dados.sql"

out="$DEST/mural-$(date +%Y-%m-%d_%H%M%S).sql.age"
echo "Crie a senha deste backup e guarde no gerenciador de senhas:"
age -p -o "$out.part" "$tmp/dados.sql"
mv "$out.part" "$out"
echo "Pronto: $out ($(du -h "$out" | cut -f1))"
