#!/usr/bin/env bash
# Build assinado do ZuluLog + latest.json do atualizador automático.
# Uso (na pasta do projeto):  bash scripts/build-release.sh
# Precisa de assinatura/zululog-updater.key (NÃO vai para o GitHub; não perder).
set -euo pipefail
cd "$(dirname "$0")/.."

KEY=assinatura/zululog-updater.key
[ -f "$KEY" ] || { echo "falta $KEY"; exit 1; }
export PATH="$USERPROFILE/.cargo/bin:$PATH"
export TAURI_SIGNING_PRIVATE_KEY="$(cat "$KEY")"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"

V=$(node -p "require('./package.json').version")
npx tauri build

B=src-tauri/target/release/bundle
EXE="$B/nsis/ZuluLog_${V}_x64-setup.exe"
SIG="$EXE.sig"
[ -f "$SIG" ] || { echo "não gerou $SIG"; exit 1; }

mkdir -p pacotes
cp "$EXE" "$SIG" pacotes/
cp "$B/msi/ZuluLog_${V}_x64_en-US.msi" pacotes/
# nome fixo: a bio do QRZ aponta para releases/latest/download/ZuluLog-setup.exe
# (o GitHub conta os downloads); enviar este arquivo também em toda release
cp "$EXE" pacotes/ZuluLog-setup.exe

# latest.json: o atualizador baixa o setup.exe da release v$V e confere com a assinatura
node -e '
const fs = require("fs");
const [v, sig] = process.argv.slice(1);
const notes = fs.existsSync("pacotes/notas-" + v + ".md") ? fs.readFileSync("pacotes/notas-" + v + ".md", "utf8") : "ZuluLog " + v;
const j = {
  version: v,
  notes,
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  platforms: {
    "windows-x86_64": {
      signature: fs.readFileSync(sig, "utf8").trim(),
      url: `https://github.com/engenhariaspark/zululog/releases/download/v${v}/ZuluLog_${v}_x64-setup.exe`,
    },
  },
};
fs.writeFileSync("pacotes/latest.json", JSON.stringify(j, null, 2) + "\n");
' "$V" "$SIG"
echo "pronto: pacotes/ZuluLog_${V}_x64-setup.exe, .msi, .sig, pacotes/latest.json e pacotes/ZuluLog-setup.exe (subir na release também)"
