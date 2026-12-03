# Krila sumraka

3D letačka igra za preglednik (iPhone Safari, ali radi i na računalu). Letiš jedrilicom
iznad proceduralnog arhipelaga u zlatnom satu i prolaziš kroz svjetlosna vrata prije nego
što se svjetlo ugasi.

## Tehnologija

- **three.js r187** s `WebGPURenderer` (WebGPU na iOS 26+, automatski pada na WebGL2)
- shaderi pisani u **TSL-u** (three.js shading language → WGSL/GLSL)
- sve je proceduralno: teren, more, drveće, oblaci, zvuk — nema vanjskih assetova
- nema build koraka: statične datoteke, three.js je u `lib/`

## Struktura

| Datoteka | Što radi |
|---|---|
| `src/main.js` | renderer, petlja, kamera, post-processing (bloom, vinjeta), stanja igre |
| `src/heightfield.js` | proceduralni arhipelag (simplex + ridged šum) |
| `src/terrain.js` | teren (pijesak/trava/stijena/snijeg), more (dubina, pjena, valovi), drveće |
| `src/sky.js` | Preetham nebo, okolinska mapa, sunce sa sjenama, magla u boji neba |
| `src/effects.js` | oblaci, lebdeće čestice, iskre |
| `src/player.js` | jedrilica, model leta, svjetlosni tragovi |
| `src/rings.js` | svjetlosna vrata i staza |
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
- `?no=post,shadows,trees,clouds,water,motes,sky` – isključi dijelove scene
