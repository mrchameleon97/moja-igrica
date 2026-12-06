# Izrada modela likova (MPFB u Blenderu bez sučelja)

Oba lika dijele osnovnu mrežu MakeHuman/MPFB (13 380 vrhova) i isti kostur (163 kosti), pa animacije, kupaći,
zaključavanje stopala i provjere rade za oba.

- `build.py` – ona: žena ~21 god., kosa u repu (`ponytail01`), lice iz `face.json`
- `build_m.py` – on: atletski muškarac ~28 god., ~1,83 m (mišići 0,95), kratka kosa (`short01`), lice iz `face_m.json`
- `export.py` – zapeče oblik tijela (ostaju samo ARKit izrazi lica), obriše vrhove skrivene maskama, boja očiju
  (`EYES=blue|brownlight|…`), izvoz u glTF s kostima i morph targetima
- `char.mjs` – webp teksture (koža 2048, kosa 1024, ostalo 512) i meshopt sažimanje (gltf-transform)

Pokretanje (Blender kao Python modul `bpy`, MPFB dodatak u `BLENDER_USER_RESOURCES`):

```
CLOTHES= python build.py -- out/her.glb            # ona bez odjeće (kupaći se crta u shaderu kože)
EYES=blue python export.py -- out/her.blend out/her_raw.glb
python build_m.py -- out/him.glb
EYES=brownlight python export.py -- out/him.blend out/him_raw.glb
node char.mjs out/her_raw.glb ../../assets/ona.glb
node char.mjs out/him_raw.glb ../../assets/on.glb
```

Kupaći nije zasebna geometrija nego sloj u materijalu kože (`lik/swim.js`): bikini za nju, kratke uske
kupaće hlačice s pojasom i bočnom prugom za njega. Animacije su prenesene na ženski model; za muški se položaj
korijena i brzine hoda skaliraju duljinom noge, a visina kukova se po klipu podesi tako da je gležanj u dodiru s
tlom jednako nisko kao kod nje (`lik/main.js`, početak).
