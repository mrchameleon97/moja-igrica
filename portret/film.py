"""Kadrovi -> portrait.mp4 (obrada, zrno, 1248x1664 @24) i ispis brojki."""
import subprocess,sys,time,re,numpy as np; from PIL import Image; from concurrent.futures import ProcessPoolExecutor; from grade import grade
def one(f): return grade(np.array(Image.open(f'fin/{f:04d}.png').convert('RGB').resize((1248,1664),Image.LANCZOS)),f,g=.008).tobytes()
if __name__=='__main__':
    p=subprocess.Popen('ffmpeg -y -loglevel error -f rawvideo -pix_fmt rgb24 -s 1248x1664 -r 24 -i - -c:v libx264 -preset slow -crf 19 -pix_fmt yuv420p -movflags +faststart portrait.mp4'.split(),stdin=subprocess.PIPE)
    with ProcessPoolExecutor(4) as ex:
        for b in ex.map(one,range(1,362)): p.stdin.write(b)
    p.stdin.close(); p.wait(); s=int(time.time()-int(open('t0').read())); L=open('final.log').read()
    print(f'ukupno vrijeme: {s//3600} h {s%3600//60} min | krugova pregleda: {open("krugovi").read().strip()} |',re.search('TROKUTA.*',L)[0])
