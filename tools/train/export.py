"""Empaquette les réseaux entraînés pour clean.js. Usage : python export.py sortie.bin... modele.pt"""
import sys,base64,numpy as np,torch
def pack(path):
    m=torch.load(path,map_location='cpu'); sd={k:v.numpy() for k,v in m['sd'].items()}; W,D=m['W'],m['D']; G=W//16
    out=[]
    def layer(w,b):
        # w : sorties, entrées, y, x. Une mat4 (par colonnes) par point, texture lue, texture écrite.
        O,I,K,_=w.shape
        a=w.reshape(O//4,4,I//4,4,K*K).transpose(4,2,0,3,1)   # point, lue, écrite, colonne(entrée), ligne(sortie)
        out.extend([a.reshape(-1),b.reshape(-1)])
    for g in range(G): layer(sd['head.weight'][g*16:g*16+16],sd['head.bias'][g*16:g*16+16])
    for i in range(D):
        for g in range(G): layer(sd[f'body.{i}.weight'][g*16:g*16+16],sd[f'body.{i}.bias'][g*16:g*16+16])
    layer(sd['tail.weight'],sd['tail.bias'])
    return base64.b64encode(bytes([G,D])+np.concatenate(out).astype('<f2').tobytes()).decode()
if __name__=='__main__':
    for p in sys.argv[1:]: s=pack(p); open(p.replace('.pt','.b64'),'w').write(s); print(p,len(s))
