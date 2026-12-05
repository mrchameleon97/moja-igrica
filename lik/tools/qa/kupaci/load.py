# učitavanje mreže koju izveze dump.js (restP = koordinate kroja, armW, indeksi, položaj u stajanju, najjača kost)
import numpy as np, json
M = json.load(open('mesh.json')); n = M['n']
R = np.fromfile('R.bin', np.float32).reshape(-1, 3)
A = np.fromfile('A.bin', np.float32)
I = np.fromfile('I.bin', np.uint32).reshape(-1, 3)
P = np.fromfile('P.bin', np.float32).reshape(-1, 3)
B = np.fromfile('B.bin', np.int16)
names = M['names']
