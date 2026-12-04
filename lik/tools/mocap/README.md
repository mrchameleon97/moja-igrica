# Prijenos mocapa na MPFB kostur

Ulaz: BVH datoteke iz [Bandai Namco Research Motiondataset](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset)
(CC BY-NC 4.0). Izlaz: `lik/assets/anim.json` + `anim.bin`.

- `bvh.py` – čitanje BVH-a i direktna kinematika (svjetske rotacije i položaji zglobova)
- `retarget.py` – kalibracija (glumica u mirnom stajanju ↔ model s opuštenim rukama), mapiranje zglobova
  na MPFB kosti, prijenos rotacija u svjetskom prostoru, uvijanje podlaktice, visina korijena po stopalima
- `export.py` – odabir klipova, petlje (najsličniji par kadrova, šav, uklanjanje drifta, faza od dodira
  lijeve pete), ispravak neutralne glave, kraj plesa, zapis u int16

Putanje (`D`, `GLB`) su na vrhu `retarget.py`. Pokretanje: `python3 export.py [ime klipa…]` (treba numpy).
