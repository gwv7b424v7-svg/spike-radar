#!/usr/bin/env bash
# Salva nel repository i file di stato (avvisi, watchlist, stato) aggiornati dagli script.
set -e
git config user.name "spike-radar-bot"
git config user.email "spike-radar-bot@users.noreply.github.com"
git add data/
if git diff --cached --quiet; then echo "Nessuna modifica da salvare."; exit 0; fi
git commit -m "$1" -q
for i in 1 2 3 4; do
  if git pull --rebase -q && git push -q; then echo "Salvato."; exit 0; fi
  sleep $((i * 5))
done
echo "Impossibile salvare le modifiche"; exit 1
