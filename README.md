# Skrivena uvala

Mala, vrlo detaljna jadranska uvala u zalazak sunca, za preglednik (iPhone Safari i Claude
aplikacija, ali radi i na računalu). Šetaš u prvom licu po šljunčanoj plaži, drvenom molu,
maslinama i liticama i skupljaš sedam stvari starog mornara. Kad ih sve doneseš do škrinje
kraj ognjišta, sunce zađe, upali se vatra i izađu zvijezde. Napredak se sprema.

Prijašnja igra, **Krila sumraka** (letenje jedrilicom), nalazi se u mapi [`krila/`](krila/).

**Lik na otoku** ([`lik/`](lik/)) je pokušaj fotorealističnog animiranog lika u stvarnom vremenu:
dva lika po izboru – plavokosa djevojka (21 g., u sportskom dvodijelnom kupaćem) i atletski muškarac
(28 g., ~1,83 m, kratka smeđa kosa, u kratkim kupaćim hlačicama), oba bosa, napravljena u headless Blenderu s
MPFB-om (MakeHuman, CC0; skripte u `lik/tools/model/`), s 52 ARKit izraza lica i istim kosturom od 163 kosti, na malom otoku (~50 m): teren s fotoskeniranim
slojevima (pijesak, trava, zemlja, stijena), vlati trave, more s valovima i prozirnošću, nebo iz
HDR fotografije (Poly Haven, CC0), drvo, grmlje, stijene, mol i ognjište.
Kosa od ~30 000 vlasi (Kajiya-Kay), koža s raspršenjem i mikroreljefom, oči s lakom, GTAO, TRAA.

Animacije tijela su **motion capture** snimke iz skupa
[Bandai Namco Research Motiondataset](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset)
(© Bandai Namco Research Inc., licenca **CC BY-NC 4.0**, samo nekomercijalno), prenesene na MPFB
kostur vlastitom skriptom (kalibracija smjerova kostiju, prijenos rotacija u svjetskom prostoru,
raspodjela uvijanja podlaktice, ispravak neutralnog položaja glave, petlje sa spojenim šavom).
Hod i trčanje (prirodan stil) miješaju se po brzini s usklađenom fazom koraka koja točno prati brzinu
(stopala ne klize), u okretu na mjestu lik napravi korake; stajanje je proceduralno prebacivanje težine
s noge na nogu (stopala drži IK); jednokratni pokreti: mahanje, naklon, pokazivanje, navijanje, ples
(21 s) – pomak i okret na kraju pokreta prelaze na lik pa se ne vraća klizanjem.
Povrh mocapa: noge na neravnom tlu (IK dviju kostiju, tijelo se spusti za niže stopalo), nagib u
zavoju, disanje, pogled i glava prate kameru, treptanje, devet emocija lica, osmijeh.
Kupaći (gornji dio s naramenicama preko ramena do leđne trake + gaćice) je sloj u shaderu kože: rubovi su
analitički iz položaja u mirovanju, a na ramenima iz poze stajanja (da naramenica u stajanju bude ravna),
jednolik porub, pletivo; ispod njega je geometrija zaglađena (`lik/swim.js`). Muški lik ima uske kratke kupaće
hlačice (pojas, porub i bočna pruga) na isti način.
Animacije su prenesene na ženski model; za muški (dulje noge, drukčiji omjer bedra i potkoljenice) se pri
učitavanju prilagode: vodoravni pomaci i brzine razmjerno duljini noge, visina kukova po kadru tako da je niže
stopalo jednako visoko kao kod nje (referenca `lik/assets/anim_ref.json`), brzina hoda i trčanja iz pomaka
stopala u osloncu (inače kliže); uz to malo širi stav, podignuto stopalo u zamahu (ne struže) i najmanji
razmak stopala nakon okreta.
Stopala: ispravljen nagib stopala iz mocapa i zaključavanje stopala na tlu dok nosi težinu (zakretanje samo
oko okomice); pri odrazu miruje jastučić stopala (peta se diže oko njega), pri doskoku peta. Stopalo se na tlo postavlja po stvarnim točkama tabana iz mreže (ne po kosti gležnja): ništa ne
ulazi u tlo i oslonac ne lebdi, prsti se pri odrazu savijaju u zglobu, a kad noga ne dosegne tlo, kukovi se
malo spuste. Šake i podlaktice ne ulaze u bedra i trup (dijelovi tijela izmjereni iz mreže, ruka se odmakne
u ramenu), prsti opuštene šake su skupljeni. Provjera se radi mjerenjem mreže (`lik/tools/qa/`).
Upravljanje: na početku hodaš sam – joystick (do 3/4 hod, dalje trčanje, rub zasvijetli) ili WASD
(+Shift trčanje). Sve ostalo je u malom izborniku (☰ gore desno): lik (ona / on, pamti se), pogled,
način (upravljam / sama šeta), pokreti i izrazi lica. Kamera iz trećeg lica (prati kukove, ne ulazi u tlo, u hodu ide iza leđa).
Parametri: `?lik=ona|on`, `?webgl`, `?lite`, `?hair=N` (broj vlasi, 0 = bez), `?no=ao,aa,bloom,fog,cards,lock,sole,coll`.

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
