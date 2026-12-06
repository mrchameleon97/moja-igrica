# Provjera lika (QA)

Umjesto gledanja snimki ekrana, lik se provjerava mjerenjem stvarne mreže: scenariji se vrte u pregledniku
bez iscrtavanja (30 kadrova/s), a mreža tijela se svaki kadar skinira na procesoru (iste kosti kao u igri).

- `scenarios.js` – vremenske crte (stajanje, hod, trčanje, okreti, hod s okretom, svi pokreti)
- `qa.js` – mjerenja po kadru: najniža točka tabana iznad tla (prodiranje / lebdenje), klizanje vrhova koji su
  na tlu, prodiranje dijelova tijela (šaka/podlaktica u bedro i trup, noge jedna u drugu), zglobovi (za kostur)
  i kutna brzina kostiju (nagli skokovi). `node qa.js izlaz.json [scenarij,...]`
- `report.py` – tablica nalaza i po jedna slika po scenariju (grafovi + kostur sprijeda i iz profila);
  s trećim argumentom uspoređuje s prijašnjim mjerenjem: `python3 report.py novo.json mapa staro.json`
- `lupa.js` – uvećani isječak dijela tijela u zadanom trenutku, kamera se sama namjesti na taj dio:
  `node lupa.js prefiks walk 2.7,2.8 'footL:side,handL:front'` (smjerovi: side, in, front, back, top, low)

- `scenarios.js` sadrži i nagib (~25–38 %): `uphill`, `downhill`, `slopestand` (bočno), `slopestand2` (licem uzbrdo)
- `nagib.py` – zaključano stopalo: peta i prednji dio posebno (mm iznad tla); oboje mora biti na tlu
  (6–8 mm je i na ravnom, zaobljeni rub pete): `python3 nagib.py ona.json on.json`
- `noge.py` – usporedba likova: kut koljena, bedra i potkoljenice, položaj stopala prema kuku (u duljinama noge),
  visina kukova, nagib trupa: `python3 noge.py run ona.json on.json` (s `?no=lock,sole` je čista animacija)
- `usporedba.py` – drugi lik preko prvoga: kostur sprijeda i iz profila (oba svedena na istu visinu, u istoj fazi koraka),
  putanje tjemena, šake, koljena i gležnja te tablica kutova držanja (`<<<` = veća razlika):
  `python3 usporedba.py ona.json on.json mapa [scenarij]`
- `profil.py` – presjek tijela po sredini na skiniranoj mreži (linija leđa, prsa, trbuh, glava), bez oslanjanja na zglobove
  kralježnice koji kod dva modela ne leže na istom mjestu u tijelu: `PROFIL=1 URL=... node qa.js on.json idle,walk`,
  pa `python3 profil.py slika.png ona.json:ona on.json:on`
- `kadrovi.js` – slike iz scenarija u zadanim trenucima, kamera prati lik pod zadanim kutom:
  `node kadrovi.js on run 2,2.07,2.13 prefiks 90` (`HY`, `D` – visina i udaljenost kamere, npr. stopala izbliza)

Lik se bira u URL-u (`URL='http://lik.local/lik/?capture&webgl&no=aa,ao,bloom&hair=0&lik=on'`). Datoteke se
poslužuju izravno iz repozitorija (Playwright `route`), bez poslužitelja. Treba Playwright (Chromium), numpy i matplotlib.

## Rezultat zadnje dorade (prije → sada, najgori slučaj po scenariju)

| Mjera | Prije | Sada |
|---|---|---|
| prodiranje stopala u tlo | do 96 mm (trčanje) | ≤ 1,5 mm |
| razmak stopala u osloncu (prosjek) | do 17 mm | ≤ 1 mm |
| prodiranje šake u bedro/trup | 30+ mm | 4–15 mm |
| nagli skok kosti | do 76 rad/s (ples) | ≤ 15 rad/s |

## Klizanje stopala (prije → sada, ukupni put vrhova tabana koji klize po tlu, lijevo / desno)

| Scenarij | Prije | Sada |
|---|---|---|
| hod (start s okretom ~170°) | 165 / 110 cm | 113 / 72 cm |
| hod ravno (nakon okreta) | 35 / 41 cm | 22 / 16 cm |
| trčanje | 134 / 102 cm | 104 / 67 cm |
| okret 90° u mjestu | 64 / 23 cm | 44 / 13 cm |
| hod s okretom | 191 / 133 cm | 143 / 80 cm |
| pokazivanje, navijanje, naklon | 5–23 cm | 1–2 cm |

`qa.js` za svako stopalo bilježi i stanje brave (`lock`, `pv` = točka dodira prsti/peta), pa se klizanje
može rastaviti po fazama koraka.


## Kupaći (`kupaci/`)

Brza provjera kroja izvan preglednika: `node kupaci/dump.js` izveze mrežu (koordinate kroja, težine ruku,
položaj u stajanju), `kroj.py` je preslika polja iz `lik/swim.js`, `render.py izlaz.png` iscrta tijelo s
maskom i porubom iz šest pogleda (sekunde, bez GPU-a), a `strapcheck.py` po kutu oko ramena ispiše koliko
je sredina naramenice udaljena od ruba (stari jednodijelni: do −3 mm na vrhu ramena = rupa; sada 10–13 mm
cijelim putem). Skripte se pokreću iz mape u kojoj su izvezene datoteke.

`pukotine.py` provjeri da se mreža u pozi nigdje ne rastvara: kopije vrha na šavu UV-a moraju ostati na istom
mjestu, a spojena mreža ne smije imati rubnih bridova. Tako je nađena pukotina u preponama (zaglađivanje ispod
kupaćeg pomicalo je kopije na šavu svaku prema svojim susjedima, razmak do 7 cm); sada 0 mm i 0 rubova.

## Muški lik: stav nogu (usporedni kostur)

Kostur muškog lika preko ženskog pokazao je da mu stopala u stajanju stoje na 23 % visine (kod nje 12 %), u obliku slova A:
potkoljenica se prenosila lokalnom razlikom od mirovanja, a njegova u mirovanju stoji ~7° prema van u odnosu na bedro.
Sada se potkoljenici u mirovanju poravna smjer s njezinim (stalni zakret, stopalo zadrži svoj), a umjetno širenje
stava je uklonjeno: stopala 13,5 % visine (kukovi su mu i razmjerno nešto širi), koljena prate njezina u svim scenarijima.
