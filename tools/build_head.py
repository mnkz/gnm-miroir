"""Prépare head.png pour GNM Miroir à partir du head.png du portfolio :
efface barbichette et sourcils (redessinés en SVG), repeint monture et contour."""
import numpy as np, cv2, potrace, json, sys
from PIL import Image
ref=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32)   # kz-head.png 1024
h=np.array(Image.open(sys.argv[2]).convert('RGBA')).astype(np.float32)       # head.png portfolio
NAVY=np.array([20,35,47],np.float32); SKIN=np.array([255,228,188],np.float32); O=133
ink=np.linalg.norm(ref-NAVY,axis=2)<120
H,W=ink.shape; yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
def trace(mask):
    pl=potrace.Bitmap(~mask).trace(turdsize=4,alphamax=1.0,opticurve=True,opttolerance=0.2); d=[]
    for c in pl:
        s=c.start_point; p=[f"M{s.x:.1f} {s.y:.1f}"]
        for sg in c.segments:
            p.append(f"L{sg.c.x:.1f} {sg.c.y:.1f}L{sg.end_point.x:.1f} {sg.end_point.y:.1f}" if sg.is_corner else f"C{sg.c1.x:.1f} {sg.c1.y:.1f} {sg.c2.x:.1f} {sg.c2.y:.1f} {sg.end_point.x:.1f} {sg.end_point.y:.1f}")
        d.append("".join(p)+"Z")
    return "".join(d)
ctr=lambda m:[round(float(np.nonzero(m)[1].mean()),1),round(float(np.nonzero(m)[0].mean()),1)]
out={}
# barbichette (composante isolée)
n,lab,st,cen=cv2.connectedComponentsWithStats(ink.astype(np.uint8),8)
i=min(range(1,n),key=lambda k:(cen[k][0]-391)**2+(cen[k][1]-738)**2)
patch=lab==i; out['patch']={'d':trace(patch),'c':ctr(patch)}
erase_patch=cv2.dilate(patch.astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7))).astype(bool)
# sourcils
RINGS=[((293,503),62,78),((505,503),66,83)]
ann=np.zeros_like(ink); lens=np.zeros_like(ink)
for c,ri,ro in RINGS:
    d=np.sqrt((xx-c[0])**2+(yy-c[1])**2); ann|=(d>ri-0.8)&(d<ro+0.8); lens|=d<ri-1
# contour gauche du visage : bords interpolés entre y=372 (259..278) et y=500 (251..266)
t=(yy-372)/128; eL=259+(251-259)*t; eR=278+(266-278)*t
edge=(xx<=eR+1.5)  # tout ce qui est à gauche du bord intérieur du contour reste intact
boxL=(xx>=240)&(xx<=370)&(yy>=378)&(yy<=446); boxR=(xx>=430)&(xx<=605)&(yy>=376)&(yy<=450)
erase=erase_patch.copy()
for name,box in (('browL',boxL),('browR',boxR)):
    region=ink&box&~edge&~lens
    body=region&~ann
    n2,lab2,st2,_=cv2.connectedComponentsWithStats(body.astype(np.uint8),8)
    big=lab2==(1+np.argmax(st2[1:,4]))
    shape=cv2.dilate(big.astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(3,3))).astype(bool)&region
    out[name]={'d':trace(shape),'c':ctr(big)}
    erase|=cv2.dilate(region.astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5))).astype(bool)&~lens
ys,xs=np.nonzero(erase)
for y,x in zip(ys,xs):
    hy,hx=y-O,x-O
    if not(0<=hy<h.shape[0] and 0<=hx<h.shape[1]) or h[hy,hx,3]<250: continue
    cov=0.0
    if y<700:
        for c,ri,ro in RINGS:
            d=float(np.hypot(x-c[0],y-c[1])); cov=max(cov,float(np.clip(min(d-ri,ro-d)+0.5,0,1)))
        tt=(y-372)/128; a=259+(251-259)*tt; b=278+(266-278)*tt
        cov=max(cov,float(np.clip(min(x-a,b-x)+0.5,0,1)))
    h[hy,hx,:3]=SKIN*(1-cov)+NAVY*cov
Image.fromarray(np.clip(h,0,255).astype(np.uint8)).save(sys.argv[3],optimize=True)
json.dump(out,open(sys.argv[4],'w'))
print({k:v['c'] for k,v in out.items()})
