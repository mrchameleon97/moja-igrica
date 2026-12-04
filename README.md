# Skrivena uvala

Mala, vrlo detaljna jadranska uvala u zalazak sunca, za preglednik (iPhone Safari i Claude
aplikacija, ali radi i na računalu). Šetaš u prvom licu po šljunčanoj plaži, drvenom molu,
maslinama i liticama i skupljaš sedam stvari starog mornara. Kad ih sve doneseš do škrinje
kraj ognjišta, sunce zađe, upali se vatra i izađu zvijezde. Napredak se sprema.

Prijašnja igra, **Krila sumraka** (letenje jedrilicom), nalazi se u mapi [`krila/`](krila/).

**Lik** ([`lik/`](lik/)) je pokušaj fotorealističnog animiranog lika u stvarnom vremenu:
plavokosa djevojka (21 g.) napravljena u headless Blenderu s MPFB-om (MakeHuman, CC0), s
52 ARKit izraza lica i kosturom od 163 kosti. U pregledniku: kosa od ~30 000 vlasi generiranih iz
frizure (Kajiya-Kay odsjaji), koža s mikroreljefom, oči s lakom, GTAO, TRAA, studijsko HDR svjetlo.
Animacija: disanje, prebacivanje težine, treptanje, sakade, glava i oči prate kameru, osmijeh,
devet emocija (ARKit kombinacije + držanje glave) i proceduralni hod (krivulje kuka, koljena i
gležnja, njihanje zdjelice i ruku, stopala na podu) s joystickom / WASD ili automatskom šetnjom.
Model se gradi skriptama u headless Blenderu (oblik lica i tijela su MPFB "targeti").
Parametri: `?webgl`, `?hair=N` (broj vlasi, 0 = bez), `?no=ao,aa,cards`, `?bump=0.35`.

## Grafika

- **three.js r187** s `WebGPURenderer` (WebGPU na iOS 26+, automatski pada na WebGL2), shaderi u **TSL-u**
- fotoskenirani modeli i PBR teksture s **Poly Haven** (CC0): litice, stijene, drveće, grmlje,
  mol, brod, predmeti; HDR nebo zalaska sunca (kodirano kao boja + logaritamsko pojačanje u WebP-u)
- teren 650² (0,4 m): pet fotoskeniranih slojeva miješanih po visini zrnaca (oblutci proviruju kroz
  pijesak), triplanarna stijena na strminama, mokra obala, kaustike pod vodom; slojevi su u
  poljima tekstura da shader ostane ispod granice od 16 tekstura
- more: analitički valovi, planarni odraz, lom svjetla s apsorpcijom po dubini, pjena uz obalu
- trava (instancirane vlati po komadima, vjetar), lišće s prozirnošću u protusvjetlu
- kaskadne sjene (CSM), okolinsko svjetlo iz neba, GTAO, TRAA, bloom, AgX, color grading
- proceduralni zvuk: valovi na šljunku, cvrčci, galebovi, koraci po podlozi, vatra

## Struktura

| Datoteka | Što radi |
|---|---|
| `src/main.js` | renderer, učitavanje, post-processing, igra, izbornici, petlja |
| `src/world.js`, `src/worldWorker.js` | obala, visine terena, maska trave, mapa hodanja (u Web Workeru) |
| `src/terrain.js` | materijal terena (slojevi, normale, mokro, kaustike) |
| `src/water.js` | more |
| `src/sky.js` | HDR nebo, okolinska kubna mapa, sunce s CSM sjenama, magla, noćno nebo |
| `src/props.js` | učitavanje modela, raspored uvale (`LAYOUT`), lišće s vjetrom |
| `src/grass.js` | trava |
| `src/items.js` | mornarove stvari i vatra |
| `src/player.js` | kontrole (dodir / tipkovnica / miš) i hodanje u prvom licu |
| `src/audio.js` | zvuk (WebAudio) |
| `assets/` | modeli (`.glb`, meshopt + WebP), teksture terena, nebo |

## Kontrole

- **iPhone:** lijevi palac hodanje, desni palac pogled
- **računalo:** W A S D / strelice, povlačenje mišem, Q / E okretanje

## Pokretanje lokalno

```sh
python3 -m http.server 8000
# otvori http://localhost:8000          (nova igra)
#        http://localhost:8000/krila/   (stara igra)
```

## Dijagnostika (URL parametri)

- `?webgl` – prisilno WebGL2 umjesto WebGPU
- `?dpr=1.5` – maksimalna gustoća piksela; `?exp=0.5` – ekspozicija
- `?q=low` – rjeđa trava
- `?no=post,aa,ao,bloom,shadows,csm,reflect,water,grass,trees,shrubs,props,ship` – isključi dijelove scene

## Zasluge

Modeli, teksture i HDRI: [Poly Haven](https://polyhaven.com) (CC0).
