# Prijenos mocapa na MPFB kostur

Ulaz: BVH datoteke iz [Bandai Namco Research Motiondataset](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset)
(CC BY-NC 4.0). Izlaz: `lik/assets/anim.json` + `anim.bin`.

- `bvh.py` – čitanje BVH-a i direktna kinematika (svjetske rotacije i položaji zglobova)
- `retarget.py` – kalibracija (glumica u mirnom stajanju ↔ model s opuštenim rukama), mapiranje zglobova
  na MPFB kosti, prijenos rotacija u svjetskom prostoru, uvijanje podlaktice (kut se
  prati kontinuirano iz kadra u kadar, inače kod zakreta šake preko 180° podlaktica preskoči), visina korijena po stopalima
- `export.py` – odabir klipova, petlje (najsličniji par kadrova, šav, uklanjanje drifta, faza od dodira
  lijeve pete), ispravak neutralne glave, ispravak nagiba stopala
  (skeleti se razlikuju u kutu gležanj→prsti; referentni stojeći kadar se svodi na kut modela pa prsti ne
  ulaze u tlo), kraj plesa, zapis u int16
- `procidle.py` – stajanje: skup nema mirnog stajanja (samo plesne poze), pa se gradi iz neutralne poze
  (prvi kadar mahanja) sa sporim prebacivanjem težine s noge na nogu; stopala drži IK dviju kostiju, a
  ruke se istim IK-om spuštaju uz bokove (šaka uz bok bedra, dlan prema bedru, lakat okrenut prema
  natrag a ne van, uvijanje raspodijeljeno na podlakticu i zglob)
- `sheet.py` – brzi kontakt-list BVH snimke (sprijeda i sa strane) za odabir klipova:
  `python3 sheet.py izlaz.png dataset-2_walk_normal_004:60:120 …`

Stilovi: hod i trčanje su `normal` (stil `feminine` je teatralan, prekriženi koraci i raširene šake,
`youthful` je poskakivav), navijanje je `youthful`, ples je mirniji dio `dance-long`.

Putanje (`D`, `GLB`) su na vrhu `retarget.py`. Pokretanje: `python3 export.py [ime klipa…]` (treba numpy).
Pozor: s imenima klipova zapisuje se *samo* ti klipovi, za cijeli skup pokreni bez argumenata.
