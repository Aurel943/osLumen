#!/usr/bin/env python3
"""Écrit latest.json pour le module de mise à jour de Tauri, à partir des installateurs signés (fichiers .sig).

Usage : latest-json.py dossier_des_installateurs url_de_la_version version sortie.json
N'écrit rien s'il n'y a aucun installateur signé (clé de signature absente).
"""
import datetime, glob, json, os, sys

dist, base, version, out = sys.argv[1:5]

# Installateur → clé de plateforme lue par l'appli selon la façon dont elle a été installée.
KINDS = [('windows-x86_64-nsis', '*-setup.exe'), ('windows-x86_64-msi', '*.msi'),
         ('darwin-aarch64-app', '*.app.tar.gz'), ('linux-x86_64-appimage', '*.AppImage')]
# Clés génériques, pour une appli qui ne sait pas comment elle a été installée.
# L'appli Mac est universelle : la même archive sert aux Mac à puce Apple et aux Mac Intel.
FALLBACK = {'windows-x86_64': 'windows-x86_64-nsis', 'darwin-aarch64': 'darwin-aarch64-app', 'darwin-x86_64-app': 'darwin-aarch64-app',
            'darwin-x86_64': 'darwin-aarch64-app', 'linux-x86_64': 'linux-x86_64-appimage'}

platforms = {}
for key, pattern in KINDS:
    for f in sorted(glob.glob(os.path.join(dist, '**', pattern), recursive=True)):
        if os.path.exists(f + '.sig'):
            # GitHub remplace les espaces des noms de fichiers publiés par des points.
            name = os.path.basename(f).replace(' ', '.')
            platforms[key] = {'signature': open(f + '.sig').read().strip(), 'url': base + name}
            break
for key, src in FALLBACK.items():
    if src in platforms:
        platforms[key] = platforms[src]

if platforms:
    with open(out, 'w') as fh:
        json.dump({'version': version, 'notes': f'Lumen OS {version}',
                   'pub_date': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
                   'platforms': platforms}, fh, indent=2)
    print('latest.json :', ', '.join(sorted(platforms)))
else:
    print('Aucun installateur signé : pas de latest.json')
