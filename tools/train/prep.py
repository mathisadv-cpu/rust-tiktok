"""Fabrique des paires (vidéo compressée comme sur TikTok, original) en petits extraits de 8 images."""
import sys,glob,os,random,subprocess,numpy as np,cv2
from concurrent.futures import ThreadPoolExecutor
cv2.setNumThreads(1)
FF=['ffmpeg','-v','error','-y','-threads','2']
T,C=8,256
VAL=('tractor','life','tos_8300','a_mor4_545','a_mor3_510','a_pep_360','a_mor4_105')
def run(args,inp=None): 
    r=subprocess.run(FF+args,input=inp,capture_output=True); assert not r.returncode,r.stderr.decode()[-400:]; return r.stdout
def raw(path,w,h): return np.frombuffer(run(['-i',path,'-f','rawvideo','-pix_fmt','rgb24','-sws_flags','lanczos+accurate_rnd+full_chroma_int','-']),np.uint8).reshape(-1,h,w,3)
def job(a):
    src,k,out,perclip=a
    rng=random.Random(f'{src}{k}'); name=os.path.basename(src)[:-4]; tmp=f'tmp/{name}_{k}'
    # Taille de la version TikTok, puis dégradations de l'envoi (petite source, premier encodage).
    h0=rng.choice([1080,1080,1080,720,576]); sw,sh=map(int,subprocess.run(['ffprobe','-v','error','-select_streams','v','-show_entries','stream=width,height','-of','csv=p=0',src],capture_output=True,text=True).stdout.strip().strip(',').split(','))
    w,h=[round(v*h0/1080)//8*8 for v in (sw,sh)]
    n=40; start=rng.choice([0,20,40]) if name.startswith('r_') and 'tos' not in name else 0
    hq=tmp+'_hq.mkv'; run(['-ss',str(start/25),'-i',src,'-frames:v',str(n),'-vf',f'scale={w}:{h}:flags=lanczos','-c:v','libx264','-preset','ultrafast','-qp','2','-pix_fmt','yuv420p',hq])
    s=rng.choice([1,1,1,rng.uniform(.6,.95)]); f=[]
    if s<1: f=[f'scale={int(w*s)//2*2}:{int(h*s)//2*2}:flags=bicubic',f'scale={w}:{h}:flags={rng.choice(["bicubic","bilinear","lanczos"])}']
    lq=tmp+'_1.mp4'; run(['-i',hq]+(['-vf',','.join(f)] if f else [])+['-c:v','libx264','-preset','veryfast','-crf',str(rng.randint(17,25)),'-pix_fmt','yuv420p',lq])
    lq2=tmp+'_2.mp4'; crf=rng.randint(24,33); mb={1080:4500,720:2200,576:1400}[h0]
    if rng.random()<.5: c=['-c:v','libx265','-preset','fast','-crf',str(crf),'-x265-params',f'log-level=none:pools=4:vbv-maxrate={mb}:vbv-bufsize={mb*2}']
    else: c=['-c:v','libx264','-preset','medium','-crf',str(crf),'-maxrate',f'{mb}k','-bufsize',f'{mb*2}k']
    run(['-i',lq]+c+['-pix_fmt','yuv420p',lq2])
    A,B=raw(lq2,w,h),raw(hq,w,h); m=min(len(A),len(B)); dis=cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
    for p in (hq,lq,lq2): os.remove(p)
    X=np.zeros((perclip,T,C,C,3),np.uint8);Y=np.zeros_like(X);F=np.zeros((perclip,T,C//4,C//4,2),np.float16)
    small=lambda im:cv2.cvtColor(cv2.resize(im,(w//4,h//4),interpolation=cv2.INTER_AREA),cv2.COLOR_RGB2GRAY)
    i=0;tries=0
    flows={}
    def flow(t):
        if t not in flows: flows[t]=dis.calc(small(A[t]),small(A[t-1]),None)  # d'où vient chaque point de l'image t
        return flows[t]
    while i<perclip:
        t0=rng.randint(0,m-T); y=rng.randint(0,(h-C)//4)*4; x=rng.randint(0,(w-C)//4)*4
        c=B[t0+4,y:y+C,x:x+C]; tries+=1
        if tries<perclip*6 and cv2.Laplacian(c,cv2.CV_32F).std()<4.: continue   # évite les aplats sans rien à apprendre
        X[i]=A[t0:t0+T,y:y+C,x:x+C];Y[i]=B[t0:t0+T,y:y+C,x:x+C]
        for j in range(1,T): F[i,j]=flow(t0+j)[y//4:(y+C)//4,x//4:(x+C)//4]*4
        i+=1
    np.savez(out,X=X,Y=Y,F=F); return name,k,w,h,crf
if __name__=='__main__':
    os.makedirs('tmp',exist_ok=True)
    for d in ('train','val'): os.makedirs(d,exist_ok=True)
    jobs=[]
    for src in sorted(glob.glob('src/*.mkv')):
        name=os.path.basename(src)[:-4]; v=any(k in name for k in VAL)
        for k in range(2 if v else int(sys.argv[1])):
            out=f'{"val" if v else "train"}/{name}_{k}.npz'
            if not os.path.exists(out): jobs.append((src,k,out,6 if v else 10))
    print(len(jobs),'lots')
    with ThreadPoolExecutor(6) as ex:
        for r in ex.map(job,jobs): print(*r,flush=True)
