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

Pokreće se uz lokalni poslužitelj (`python3 -m http.server 8766` u korijenu repozitorija); drugi URL se zada
varijablom `URL`. Treba Playwright (Chromium), numpy i matplotlib.

## Rezultat zadnje dorade (prije → sada, najgori slučaj po scenariju)

| Mjera | Prije | Sada |
|---|---|---|
| prodiranje stopala u tlo | do 96 mm (trčanje) | ≤ 1,5 mm |
| razmak stopala u osloncu (prosjek) | do 17 mm | ≤ 1 mm |
| prodiranje šake u bedro/trup | 30+ mm | 4–15 mm |
| nagli skok kosti | do 76 rad/s (ples) | ≤ 15 rad/s |
