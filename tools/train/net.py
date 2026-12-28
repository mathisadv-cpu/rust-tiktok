import torch,torch.nn as nn,torch.nn.functional as F
PERM=[0,1,2,3,4,5,6,7,16,17,18,19,20,21,22,23,8,9,10,11,12,13,14,15,24,25,26,27,28,29,30,31]  # textures 0 1 4 5 | 2 3 6 7
class Net(nn.Module):
    """Nettoie une image, vue en blocs de 2x2 points. Les couches larges sont en groupes de 16 canaux,
    croisés une couche sur deux (PERM est sa propre inverse)."""
    def __init__(s,W,D):
        super().__init__(); s.W,s.D,s.G=W,D,W//16
        s.head=nn.Conv2d(12,W,3,padding=1); s.body=nn.ModuleList(nn.Conv2d(W,W,3,padding=1,groups=s.G) for _ in range(D)); s.tail=nn.Conv2d(W,12,1)
        for c in s.body: nn.init.kaiming_normal_(c.weight,nonlinearity='relu'); c.weight.data*=.3; nn.init.zeros_(c.bias)
        nn.init.zeros_(s.tail.weight);nn.init.zeros_(s.tail.bias)
    def forward(s,image):
        x=s.head(F.pixel_unshuffle(image,2))
        for i,c in enumerate(s.body):
            if s.G==2 and i%2: x=x+c(F.relu(x[:,PERM]))[:,PERM]
            else: x=x+c(F.relu(x))
        return image+F.pixel_shuffle(s.tail(F.relu(x)),2)
def warp(prev,flow):
    """flow en pixels, à la résolution /4 : prev(p+flow(p)), comme dans l'app."""
    n,_,h,w=prev.shape
    f=F.interpolate(flow,size=(h,w),mode='bilinear',align_corners=False)
    y,x=torch.meshgrid(torch.arange(h,device=prev.device),torch.arange(w,device=prev.device),indexing='ij')
    g=torch.stack([(x+f[:,0]+.5)*2/w-1,(y+f[:,1]+.5)*2/h-1],-1)
    return F.grid_sample(prev,g,mode='bicubic',padding_mode='border',align_corners=False)
def steady(cur,last,flow,amount=.6,limit=.01):
    """Mélange avec l'image précédente là où les deux concordent : calme le fourmillement."""
    w=warp(last,flow); d=F.avg_pool2d(F.pad((w-cur).abs().mean(1,keepdim=True),(2,2,2,2),mode='replicate'),5,1)
    return cur+amount*torch.exp(-(d/limit)**2)*(w-cur)
