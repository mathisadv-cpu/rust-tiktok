import glob,numpy as np
for d in ('train','val'):
    for p in 'ar':
        fs=sorted(glob.glob(f'{d}/{p}_*.npz')); n=[len(np.load(f)['F']) for f in fs]
        first=np.load(fs[0])
        for k in 'XYF':
            m=np.lib.format.open_memmap(f'{d}_{p}_{k}.npy','w+',first[k].dtype,(sum(n),)+first[k].shape[1:]); i=0
            for f,c in zip(fs,n): m[i:i+c]=np.load(f)[k]; i+=c
            m.flush(); del m
        print(d,p,sum(n),flush=True)
