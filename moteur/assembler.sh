#!/bin/sh
# Compile le moteur de l'assistant et le range, prêt à livrer, dans DOSSIER : le programme, ses bibliothèques, une
# variante du calcul par famille de processeurs (choisie au démarrage) et la licence de llama.cpp.
#   sh moteur/assembler.sh DOSSIER
set -eu
ici=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
sortie=$(cd "$1" && pwd)
cd "$ici"
cargo build --release --locked
libs=$(find target/release/build -path '*llama-cpp-sys-2*/out/lib*' -name 'libllama.so.0' | head -n 1)
[ -n "$libs" ] || { echo "bibliothèques introuvables" >&2; exit 1; }
libs=$(dirname "$libs")
install -m 755 target/release/lumen-moteur "$sortie/lumen-moteur"
# Celles que le programme demande : selon la machine, l'éditeur de liens y ajoute ou non libllama-common.
for l in libggml-base libggml libllama $(objdump -p target/release/lumen-moteur | sed -n 's/^ *NEEDED *\(libllama-common\)\.so\.0$/\1/p'); do
  install -m 644 "$libs/$l.so.0" "$sortie/$l.so.0"
done
for l in "$libs"/../backends/libggml-cpu-*.so; do install -m 644 "$l" "$sortie/$(basename "$l")"; done
strip --strip-unneeded "$sortie"/*.so*
licence=$(find "${CARGO_HOME:-$HOME/.cargo}/registry/src" -path '*llama-cpp-sys-2-*/llama.cpp/LICENSE' | head -n 1)
install -m 644 "$licence" "$sortie/LICENCE-llama.cpp"
# Rien ne doit manquer, et toutes les variantes doivent être là.
if ldd "$sortie/lumen-moteur" | grep 'not found'; then exit 1; fi
ls "$sortie"/libggml-cpu-*.so >/dev/null
"$sortie/lumen-moteur" --essai
du -sh "$sortie"
