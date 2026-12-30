"""Reconstruct a moving monocular view of the layout. All distances in metres.

No fixed camera extrinsics or original capture timebase are available.
Fit the display observations, keeping deck stance and limb lengths common
with the grab clip. See CREDITS.txt for the source and uncertainties.
"""
import csv
import json
from pathlib import Path
import sys

import numpy as np
from scipy.ndimage import gaussian_filter1d

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from temporal import fit_sequence
sys.path.insert(0, str(HERE.parent/'snowflip'))
from lift import skeleton, mat, NAMES

START, TOUCH, END = 276, 468, 510
FRAMES = np.arange(START, END+1)
FOCAL = 510.0  # effective focal length in the 640 × 360 measurement plane


def marks(file):
    a = np.full((len(FRAMES),len(NAMES),2), np.nan)
    with (HERE/file).open() as stream:
        for row in csv.DictReader(stream):
            for j,key in enumerate(NAMES):
                if row[key]:
                    a[int(row['frame'])-START,j] = list(map(float,row[key].split()))
    return a


def project(x,pts):
    angles=x[:,[4,3,5,7,6]]*[-1,1,1,1,1]
    rot=mat('XY',angles[:,:2])@mat('ZYX',angles[:,2:])
    world=pts@rot.transpose(0,2,1)
    scale=x[:,None,2:3]
    return x[:,None,:2]-world[:,:,:2]*scale/(1+world[:,:,2:]*scale/FOCAL)


def initial():
    # Broad camera path and board winding initialization. The camera passes
    # below the rider. Late in the shot, the body moves away from the lens.
    x=np.zeros((len(FRAMES),32))
    def curve(*v):
        return np.interp(FRAMES,[276,305,332,369,404,432,467,486,510],v)
    x[:,0]=curve(395,357,356,376,394,415,417,405,400)
    x[:,1]=curve(202,110,75,101,192,247,301,281,262)
    x[:,2]=curve(53,59,65,62,60,61,62,48,40)
    x[:,3]=curve(.58,.58,.49,.08,-.3,-.68,-.91,-1.04,-1.12)
    x[:,4]=curve(-.23,-.41,-.51,-.52,-.36,-.12,.04,.09,.13)
    x[:,5]=curve(.71,1.65,2.35,3.22,4.47,5.47,6.01,6.04,6.04)
    x[:,9]=curve(.75,.785,.847,.831,.78,.807,.85,.69,.65)
    x[:,10]=.078
    x[:,11]=curve(-.12,-.03,.04,.01,-.15,-.18,-.19,-.56,-.59)
    x[:,12]=-.42
    for k,s in enumerate([1,-1]):
        x[:,14+k]=.31*s
        x[:,16+3*k:19+3*k]=x[:,8:11]+[.365*s,.23,-.07]
        x[:,22+3*k:25+3*k]=x[:,8:11]+[.56*s,.16,-.18]
    return x


def solve(obs):
    n=len(obs)
    mean=initial()
    pixels=np.array([2.35,2.35,2.6,2.6,3.1,3.1,3.2,4,4,4,4,3.25,3.25,2.4])
    sigma=np.array([85,85,12,.37,.31,.31,.31,.33,.112,.092,.093,.31,.48,.26,
                    .45,.45]+[.207]*12+[.26,.17,.31,.24])
    # Curvature is in playback frame units. All tracks have Gaussian priors
    # on acceleration. Optical flow adds correlated measurements, so each
    # intermediate estimate receives less weight than a manual observation.
    curvature=np.array([.65,.66,.142,.0029,.0027,.00255,.003,.003,
                        .0016,.00165,.0014,.0029,.004,.0029,.0042,.0042]
                       +[.0025]*6+[.0032]*6+[.0026,.002,.003,.0025])
    hand=np.isfinite(marks('anchors.csv')[:,:,0])
    # Densely traced pixels are correlated, so use them as guidance
    # between key observations, without overpowering the primary marks.
    # Disagreement (in pixels) of forward and backward trajectories.
    # Distant estimates indicate occlusion, blur or a moving background.
    # Do not add a second residual for an anchor or an absent observation.
    cycle=np.genfromtxt(HERE/'cycle.csv',delimiter=',',skip_header=1)[:,1:]
    track=.58/np.sqrt(1+(np.nan_to_num(cycle)/3.0)**2)
    weights=np.where(hand,2.25,track)/pixels
    sigma[3:]*=1.55
    curvature[3:]*=1.25

    def residual(x):
        pts,extra=skeleton(x)
        reproj=np.nan_to_num(project(x,pts)-obs)*weights[:,:,None]
        # Smooth approximation of a Huber loss for partially hidden points.
        reproj/=np.sqrt(.5+.5*np.sqrt(1+(reproj/2.5)**2))
        # Avoid fitting a foreshortened arm by folding the wrist right back
        # onto the shoulder. The padded sleeve and cuff also need clearance.
        reach=np.linalg.norm(x[:,22:28].reshape(n,2,3)-pts[:,7:9],axis=-1)
        elbow=np.maximum(.204-reach,0)/.022
        return np.hstack([reproj.reshape(n,-1),extra,elbow,(x-mean)/sigma])

    return fit_sequence(mean, curvature, residual)


def metrics(err):
    e=np.linalg.norm(err,axis=-1)
    e=e[np.isfinite(e)]
    return dict(count=len(e),median=round(float(np.median(e)),3),
                rms=round(float(np.sqrt(np.mean(e**2))),3))


def bake(x,obs):
    pts,_=skeleton(x)
    screen=project(x,pts)
    i=TOUCH-START
    stats={k:metrics(screen-v) for k,v in [('anchors',marks('anchors.csv')),('all',obs)]}
    print(stats)
    data=dict(fps=30,first=0,contact=i,sourceStart=START,focal=FOCAL,stats=stats,
              space='metres, nose +X, up +Y, toe -Z',joints=NAMES,
              cameraVariables=['cx','cy','scale','azimuth','elevation'],
              camera=x[:,:5].round(6).tolist(), pelvisYZ=x[:,28:30].round(6).tolist(),
              neckZX=x[:,[31,30]].round(6).tolist(),
              boardZYX=x[:,[5,7,6]].round(6).tolist(),xyz=pts.round(6).tolist())
    (HERE/'solve.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
    # Keep the arm sweep and chest recoil through the run-out, aligned to
    # motion/halfpipe using the estimated instant of deck contact.
    clean=gaussian_filter1d(x,3.2,axis=0)
    body=skeleton(clean)[0]
    arms=np.column_stack([clean[:,j:j+3]-body[:,7+k]
                          for k in range(2) for j in (22+3*k,16+3*k)])
    recovery=np.column_stack((arms,clean[:,11:14]))[i-18:]
    (HERE/'exit.json').write_text(json.dumps(recovery.round(6).tolist(),separators=(',',':'))+'\n')
    # Normalise the visible rotation to a single 360. The crest hides the
    # initial wind-up. Ease the unmatched pitch into the game ramp at both ends.
    values=clean[:i+1]
    keys=values[:,5:].copy()
    keys[:,[25,26]]=keys[:,[26,25]]
    turn=gaussian_filter1d(keys[:,0],3.0)
    print('turn bounds',turn[0],turn[-1],np.diff(turn).min(),np.diff(turn).max())
    # Retain the fitted pitch at inversion. Correct only the occluded
    # wind-up and ramp exit, with zero slope and curvature at the joins.
    def ease(t):
        t=np.clip(t,0.,1.)
        return t*t*t*(10+t*(-15+6*t))
    u=np.linspace(0,1,len(turn))
    keys[:,0]=(turn-turn[0]*(1-ease(u/.48))+
               (2*np.pi-turn[-1])*ease((u-.66)/.34))/(2*np.pi)
    assert np.min(np.diff(keys[:,0]))>0
    keys=np.column_stack((keys,skeleton(values)[0][:,-1]))
    rows=[json.dumps(k,separators=(',',':')) for k in keys.round(6).tolist()]
    (HERE/'sample.json').write_text('[\n'+',\n'.join(rows)+'\n]\n')


if __name__=='__main__':
    obs=marks('landmarks.csv')
    bake(solve(obs),obs)
