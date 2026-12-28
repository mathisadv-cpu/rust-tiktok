"""python train.py real|anime largeur couches minutes nom [modele de départ]"""
import sys,random,time,math,threading,queue,numpy as np,torch,torch.nn.functional as F
from net import *
dom,W,D,minutes,tag=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),float(sys.argv[4]),sys.argv[5]
torch.manual_seed(1);random.seed(1);dev='cuda'
load=lambda d,p:[np.load(f'{d}_{p}_{k}.npy',mmap_mode='r') for k in 'XY']
A,R,VA,VR=load('train','a'),load('train','r'),load('val','a'),load('val','r')
main,other=(A,R) if dom=='anime' else (R,A)
net=Net(W,D).to(dev);ema=Net(W,D).to(dev);warm=len(sys.argv)>6
if warm: net.load_state_dict(torch.load(sys.argv[6],map_location=dev)['sd'])
ema.load_state_dict(net.state_dict())
to=lambda a:torch.from_numpy(a.copy()).to(dev).permute(0,3,1,2).float()/255
B,C=48,128;Q=queue.Queue(6)
def feed(k):
    rng=random.Random(k)
    while True:
        X,Y=[],[]
        for _ in range(B):
            S=main if rng.random()<.78 else other;i=rng.randrange(len(S[0]));t=rng.randrange(8);y,x=[rng.randint(0,(256-C)//2)*2 for _ in 'yx']
            X.append(S[0][i,t,y:y+C,x:x+C]);Y.append(S[1][i,t,y:y+C,x:x+C])
        try: Q.put((np.stack(X),np.stack(Y)))
        except MemoryError: time.sleep(1)  # Un autre programme occupe la mémoire : on réessaie.
for k in range(4): threading.Thread(target=feed,args=(k,),daemon=True).start()
def batch():
    X,Y=map(to,Q.get())
    for d in (-1,-2):
        if random.random()<.5: X,Y=X.flip(d),Y.flip(d)
    if random.random()<.5: X,Y=X.transpose(-1,-2),Y.transpose(-1,-2)
    return X,Y
def loss(o,y):
    d=o-y;f=torch.fft.rfft2(d.float(),norm='ortho')
    return torch.sqrt(d*d+1e-5).mean()+.08*torch.sqrt(f.real**2+f.imag**2+1e-7).mean()
def score(net,V):
    r=[]
    with torch.no_grad():
        for i in range(len(V[0])):
            x,y=to(V[0][i]),to(V[1][i]);o=net(x).clamp(0,1) if net else x;r.append(-10*math.log10(((o-y)**2).mean().item()+1e-9))
    return sum(r)/len(r)
base=score(None,VA),score(None,VR)
print('sans IA: anime %.3f réel %.3f'%base,flush=True)
opt=torch.optim.Adam(net.parameters(),1e-3,betas=(.9,.99));start=last=time.time();n=0
def save(): torch.save({'W':W,'D':D,'sd':ema.state_dict()},f'm_{tag}.pt')
while (el:=time.time()-start)<minutes*60:
    lr=(5e-4 if warm else 1.5e-3)*min(1,n/200+.02)*(.5+.5*math.cos(math.pi*el/(minutes*60)))+2e-6
    for g in opt.param_groups:g['lr']=lr
    X,Y=batch();l=loss(net(X),Y);opt.zero_grad();l.backward();torch.nn.utils.clip_grad_norm_(net.parameters(),.5);opt.step();n+=1
    with torch.no_grad():
        for a,b in zip(ema.parameters(),net.parameters()): a.lerp_(b,.002 if n>1000 else .02)
    if time.time()-last>60:
        last=time.time();print('%4.1f min %6d perte %.4f | anime %+.3f réel %+.3f'%(el/60,n,l.item(),score(ema,VA)-base[0],score(ema,VR)-base[1]),flush=True);save()
save();print('fini',n,'| anime %+.3f réel %+.3f'%(score(ema,VA)-base[0],score(ema,VR)-base[1]))
