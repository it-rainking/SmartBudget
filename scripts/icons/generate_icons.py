# Genera le icone di SmartBudget da un PNG/WebP con angoli arrotondati trasparenti.
# Uso: python3 scripts/icons/generate_icons.py scripts/icons/icona-sorgente.webp public src/app
# Richiede Pillow e numpy.
import sys, numpy as np
from PIL import Image, ImageFilter
src, pub, app = sys.argv[1:4]
im = Image.open(src).convert('RGBA').crop((130,130,894,894)); S=im.size[0]
arr=np.asarray(im).astype(float)
yy,xx=np.mgrid[0:S,0:S]/S
# fit plane on opaque border band (outside the artwork)
band=(arr[...,3]>250)&((xx<.12)|(xx>.88)|(yy<.12)|(yy>.88))
A=np.c_[xx[band],yy[band],np.ones(band.sum())]
coef=[np.linalg.lstsq(A,arr[...,c][band],rcond=None)[0] for c in range(3)]
def grad(n, off=0.0, scale=1.0):
    y,x=np.mgrid[0:n,0:n]/n
    x=(x-off)/scale; y=(y-off)/scale
    return Image.fromarray(np.stack([(coef[c][0]*x+coef[c][1]*y+coef[c][2]) for c in range(3)],-1).clip(0,255).astype(np.uint8),'RGB')
print('colors TL,BR,BL,TR', [tuple(int(coef[c][0]*x+coef[c][1]*y+coef[c][2]) for c in range(3)) for x,y in ((0,0),(1,1),(0,1),(1,0))])
soft=im.copy(); soft.putalpha(im.getchannel('A').filter(ImageFilter.MinFilter(7)).filter(ImageFilter.GaussianBlur(2)))
full=Image.alpha_composite(grad(S).convert('RGBA'),soft).convert('RGB')
for n,name in ((180,'apple-touch-icon.png'),(192,'icon-192.png'),(512,'icon-512.png')):
    full.resize((n,n),Image.LANCZOS).save(f'{pub}/{name}',optimize=True)
# maskable: original rounded icon scaled 80% over the gradient (rounded edges blend in)
bg=grad(512,51/512,410/512).convert('RGBA'); inner=soft.resize((410,410),Image.LANCZOS)
bg.alpha_composite(inner,(51,51)); bg.convert('RGB').save(f'{pub}/icon-maskable-512.png',optimize=True)
im.resize((32,32),Image.LANCZOS).save(f'{pub}/favicon-32x32.png',optimize=True)
im.resize((256,256),Image.LANCZOS).save(f'{app}/favicon.ico',sizes=[(16,16),(32,32),(48,48)])
