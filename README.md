# Krila sumraka

3D letačka igra za preglednik (iPhone Safari, ali radi i na računalu). Letiš jedrilicom
iznad proceduralnog arhipelaga u zlatnom satu. Dva načina:

- **Mirni let** – bez timera i bez kraja igre. Pronalaziš i pališ 36 lampiona koji zatim
  polako odlete u nebo; napredak se sprema. Pomoć pri tlu blago te podiže, a ako ipak
  udariš, vraćaš se u zrak.
- **Izazov** – svjetlosna vrata prije nego se svjetlo ugasi, s rekordom.

## Tehnologija

- **three.js r187** s `WebGPURenderer` (WebGPU na iOS 26+, automatski pada na WebGL2)
- shaderi pisani u **TSL-u** (three.js shading language → WGSL/GLSL)
- sve je proceduralno: teren, more, drveće, oblaci, zvuk — nema vanjskih assetova
- nema build koraka: statične datoteke, three.js je u `lib/`

## Struktura

| Datoteka | Što radi |
|---|---|
| `src/main.js` | renderer, petlja, kamera, post-processing (bloom, sunčeve zrake, color grading), načini igre |
| `src/terrainGen.js` | arhipelag 1025² + hidraulična erozija kapljicama, normale/AO/tokovi u teksturi |
| `src/terrainWorker.js` | generiranje terena u Web Workeru (ne blokira učitavanje) |
| `src/terrain.js` | teren u LOD chunkovima, more s planarnim refleksijama, drveće po chunkovima |
| `src/sky.js` | Preetham nebo, okolinska mapa, sunce s kaskadnim sjenama (CSM), magla u boji neba |
| `src/cloudTex.js`, `src/effects.js` | kumulusi s osvjetljenjem, lebdeće čestice, iskre |
| `src/gliderModel.js` | jedrilica iz koda (NACA profili krila, T-rep, kokpit) |
| `src/player.js` | model leta (mirni / izazov profil), svjetlosni tragovi |
| `src/lanterns.js` | lampioni za mirni let |
| `src/rings.js` | svjetlosna vrata i staza za izazov |
| `src/audio.js` | proceduralni zvuk (WebAudio) |
| `src/input.js` | dodir (plutajući joystick) i tipkovnica |

## Pokretanje lokalno

```sh
python3 -m http.server 8000
# otvori http://localhost:8000
```

## Dijagnostika (URL parametri)

- `?webgl` – prisilno WebGL2 umjesto WebGPU
- `?dpr=1.5` – maksimalna gustoća piksela
- `?no=post,rays,reflect,shadows,csm,trees,clouds,water,motes,sky` – isključi dijelove scene
