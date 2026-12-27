# Portret u Blenderu (samo bpy + Cycles, bez GPU-a)

Izmišljena odrasla osoba. Glava je jedna implicitna ploha napisana u numpyju (`head.py`) i pretvorena u mrežu; nema preuzetih modela, fotografija ni AI slika.

| datoteka | što radi |
|---|---|
| `head.py` | oblik glave, vrata i ramena |
| `parts.py` | majica, teksture kože i šarenice, kosa (90 000 vlasi + pramen), trepavice, obrve |
| `scene.py` | materijali, oči, svjetlo (bljeskalica), kamera 85 mm |
| `deform.py` | izrazi lica (shape keys): treptaj, smijeh, osmijeh, čeljust… |
| `rig.py` | vremenska crta 361 kadar, okret glave, kosa koja kasni |
| `final.py`, `grade.py`, `film.py` | render, obrada i `portrait.mp4` |

Pokretanje: `python3.13 -m venv v && v/bin/pip install bpy numpy scipy pillow scikit-image`, zatim `bash dijelovi.sh`, `date +%s > t0`, `echo 0 > krugovi`, `mkdir -p fin`, `v/bin/python final.py > final.log`, `v/bin/python film.py`.
`portrait.blend` (oko 175 MB) prevelik je za GitHub; `final.py` ga ponovno stvori.
