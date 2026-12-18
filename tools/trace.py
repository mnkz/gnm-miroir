"""Vectorise l'illustration de référence en pièces SVG animables (avatar-paths.js).
Usage : python3 tools/trace.py image.png   (pip install potracer opencv-python-headless pillow)
Les zones des sourcils / moustache / anneaux sont calées sur l'image d'origine (1024x1024).
"""
import numpy as np, cv2, potrace, json, sys
from PIL import Image
im=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int)
pal=np.array([[255,162,39],[20,35,47],[255,228,188]])  # fond, encre, crème
cls=((im[:,:,None,:]-pal[None,None])**2).sum(-1).argmin(-1); H,W=cls.shape
ink=(cls==1); bg=(cls==0)
n,lab,st,cen=cv2.connectedComponentsWithStats(ink.astype(np.uint8),8)
def comp_at(x,y): return lab==lab[y,x]
yy,xx=np.mgrid[0:H,0:W]
# composantes isolées
def comp_in(x0,y0,x1,y1):
    ids=[i for i in range(1,n) if st[i][0]>=x0 and st[i][1]>=y0 and st[i][0]+st[i][2]<=x1 and st[i][1]+st[i][3]<=y1 and st[i][4]>30]
    return np.isin(lab,ids)
eyeL=comp_in(280,450,345,540); eyeR=comp_in(470,450,545,540)
lip=comp_in(330,680,470,715); patch=comp_in(350,715,430,760)
# anneaux : centres/rayons estimés depuis l'intérieur crème des verres
ringL=(297,501); ringR=(505,501); RO=79
def far(c): return (xx-c[0])**2+(yy-c[1])**2 > RO**2
browL=ink&(xx>=272)&(xx<=365)&(yy>=380)&(yy<=440)&far(ringL)
browR=ink&(xx>=436)&(xx<=600)&(yy>=378)&(yy<=446)&far(ringR)
must=ink&(xx>=292)&(xx<=540)&(yy>=611)&(yy<=700)&~lip
feats=dict(eyeL=eyeL,eyeR=eyeR,browL=browL,browR=browR,must=must,lip=lip,patch=patch)
base_ink=ink.copy()
for m in feats.values(): base_ink&=~m
sil=~bg
prev=np.zeros((H,W,3),np.uint8); prev[:]=(39,162,255)
prev[sil]=(188,228,255); prev[base_ink]=(47,35,20)
cols=[(0,0,255),(0,200,0),(255,0,0),(255,0,255),(0,140,255),(200,200,0),(100,0,200)]
for (k,m),c in zip(feats.items(),cols): prev[m]=c
def to_path(mask, tol=0.2):
    bm=potrace.Bitmap(~mask.astype(bool))
    pl=bm.trace(turdsize=8, alphamax=1.0, opticurve=True, opttolerance=tol)
    out=[]
    for curve in pl:
        s=curve.start_point; d=[f"M{s.x:.1f} {s.y:.1f}"]
        for seg in curve.segments:
            if seg.is_corner: d.append(f"L{seg.c.x:.1f} {seg.c.y:.1f}L{seg.end_point.x:.1f} {seg.end_point.y:.1f}")
            else: d.append(f"C{seg.c1.x:.1f} {seg.c1.y:.1f} {seg.c2.x:.1f} {seg.c2.y:.1f} {seg.end_point.x:.1f} {seg.end_point.y:.1f}")
        out.append("".join(d)+"Z")
    return "".join(out)
def ctr(m): ys,xs=np.nonzero(m); return [round(float(xs.mean()),1), round(float(ys.mean()),1)]
parts={'sil':to_path(sil),'ink':to_path(base_ink)}
centers={}
for k,m in feats.items(): parts[k]=to_path(m); centers[k]=ctr(m)
open('avatar-paths.js','w').write("// Tracés vectorisés depuis l'illustration de référence (généré par tools/trace.py).\nexport const PARTS = "+json.dumps(parts, indent=0)+";\nexport const CENTERS = "+json.dumps(centers)+";\n")
print({k:len(v) for k,v in parts.items()}, centers)
