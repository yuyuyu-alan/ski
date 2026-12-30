"""Fit the Wildcat's visible action in the 800 x 450 display plane.

The 24 Hz clock labels encoded frames only. Neither acquisition rate nor
the speed ramp of the edit is known. No neural interpolation is used.
"""
import csv
import json
from pathlib import Path
import sys

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.interpolate import PchipInterpolator
from scipy.optimize import least_squares

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from temporal import fit_sequence
from snowflip.lift import NAMES, mat, skeleton

START, END, CONTACT, FLIP = 12, 110, 90, 20
F = np.arange(START, END+1)
FOCAL = 620.


def read(file):
    result = np.full((len(F),len(NAMES),2),np.nan)
    with (HERE/file).open() as table:
        for row in csv.DictReader(table):
            for j,key in enumerate(NAMES):
                if row[key]:
                    result[int(row['frame'])-START,j] = list(map(float,row[key].split()))
    return result


def project(x,pts):
    # Camera faces the toe edge. Reflect the image X axis for this stance.
    camera = mat('XY', x[:, [4,3]]+[0,np.pi])
    deck = mat('ZYX', x[:, [5,7,6]])
    world = pts @ (camera@deck).transpose(0,2,1)
    scale = x[:,None,2:3]
    return x[:,None,:2]+-world[:,:,:2]*scale/(1-world[:,:,2:]*scale/FOCAL)


def initial():
    x = np.zeros((len(F),32))
    def path(*v):
        return np.interp(F,[12,20,28,40,52,64,76,82,86,90,100,110],v)
    x[:,0] = path(455,473,519,493,464,440,428,418,432,431,414,400)
    x[:,1] = path(371,331,243,157,155,191,264,339,390,388,329,297)
    x[:,2] = path(150,138,120,113,107,102,104,97,90,82,76,69)
    x[:,3] = -path(.6,.39,.24,.16,.13,.2,.3,.56,.77,.81,.99,.99)
    x[:,4] = path(.1,.09,-.02,-.14,-.25,-.23,-.16,-.09,.05,.12,.18,.2)
    x[:,5] = path(.26,.67,1.22,2.11,3.04,3.97,4.68,5.07,5.89,6.39,6.40,6.34)
    fold = np.interp(F,[12,20,28,44,75,82,89,95,110],[.13,.14,.54,.91,1,.92,.14,.34,.31])
    x[:,9] = .798-.36*fold
    x[:,10] = .1+.066*fold
    x[:,11] = -.42-.53*fold
    x[:,12] = -.64
    for k,s in enumerate((1,-1)):
        x[:,14+k] = .32*s
        x[:,16+3*k:19+3*k] = x[:,8:11]+[.36*s,.16,-.13]
        x[:,22+3*k:25+3*k] = x[:,8:11]+[.5*s,-.064,-.24]
    return x


def predictions(hand):
    """Pool independent paths with a shared target, never using the target label."""
    targets=np.zeros_like(hand)
    weights=np.zeros(hand.shape[:2])
    bins={}
    with (HERE/'tracks.csv').open() as table:
        for row in csv.DictReader(table):
            i,j,k=int(row['source'])-START,int(row['target'])-START,NAMES.index(row['joint'])
            if not np.isfinite(hand[i,k,0]):continue
            distance=abs(j-i)
            point=hand[i,k]+[float(row['dx']),float(row['dy'])]
            score=(int(row['kept'])/9)/(1+float(row['spread'])**2)/distance
            bins.setdefault((j,k),[]).append((point,score))
    for (j,k),paths in bins.items():
        points,score=map(np.array,zip(*paths))
        centre=np.median(points,axis=0)
        score/=1+np.sum((points-centre)**2,axis=1)/16
        targets[j,k]=np.average(points,axis=0,weights=score)
        weights[j,k]=min(1,np.sqrt(score.sum()/1.5))/np.sqrt(1+np.median(np.sum((points-centre)**2,axis=1))/6.25)
    return targets,weights


def boot_offsets(x, obs, hand, tracks=None, prior=None):
    """Register the observed shell centres with the two fixed bindings.

    Each visible boot is a patch of shell rather than a dot at the ankle.
    Fit one 3-D offset per boot across the entire training sequence. The
    prior favours centimetre-scale corrections and the robust loss limits
    the influence of blurred, occluded or poorly tracked boots.
    """
    pts,_=skeleton(x)
    weights=np.where(np.isfinite(hand[:,2:4,0]),1.,.35)[:,:,None]

    def residual(delta):
        shells=pts[:,2:4]+delta.reshape(2,3)
        pixels=np.nan_to_num(project(x,shells)-obs[:,2:4])*weights/3.5
        if tracks is None:
            return np.r_[pixels.ravel(),delta/.028]
        # Refine one rigid marker per boot using the extra viewing angles
        # during touchdown. A track supplies a weaker cue than a manual mark.
        target,confidence=tracks
        transfer=(project(x,shells)-target[:,2:4])*confidence[:,2:4,None]
        return np.r_[pixels.ravel(),transfer.ravel()/4,delta/.03]

    start=np.zeros(6) if prior is None else prior.ravel()
    return least_squares(residual,start,loss='soft_l1').x.reshape(2,3)


def marked_skeleton(x, offsets):
    pts,extra=skeleton(x)
    if offsets is not None:
        pts[:,2:4]+=offsets
    return pts,extra


def solve(obs, hand, seed=None, offsets=None, tracks=None):
    """The uncalibrated first pass doubles as the v2.9 control."""
    mean=initial()
    pixels=np.array([3,3,4,4,5,5,5,6,6,6,6,4.5,4.5,4.1])
    weights=np.where(np.isfinite(hand[:,:,0]),1.75,.62)/pixels
    sigma=np.array([95,95,20,.62,.43,.32,.51,.52,.165,.14,.133,.48,.63,.36,
                    .5,.5]+[.32]*12+[.31,.22,.39,.33])
    curvature=np.array([3.6,3.9,1.05,.025,.021,.024,.023,.022,
                        .014,.016,.011,.031,.035,.024,.037,.037]+
                       [.021]*6+[.029]*6+[.027,.018,.039,.026])
    if offsets is not None:
        # Board-relative depth is poorly constrained by a single view.
        # Smooth it, the camera angles and the pelvis/neck rotation more
        # strongly, leaving the acceleration of the landing in the image.
        curvature[[3,4,10,18,21,24,27,28,29,30,31]]*=.78
        # Give the knees, hip, near arm, gloves and head more weight than
        # before. The far shoulder and elbow are hard to see in this view.
        weights[:,[4,5,6,8,10,11,12,13]]*=1.25
    # The trailing hand stays between the bindings during inversion. A soft
    # edge prior prevents projection from placing it behind the deck.
    grip=np.interp(F,[22,30,77,85],[0,1,1,0])[:,None]
    def residual(x):
        pts,extra=marked_skeleton(x,offsets)
        image=project(x,pts)
        err=np.nan_to_num(image-obs)*weights[:,:,None]
        # In the second pass each joint has one isotropic robust weight.
        # A bad correspondence cannot steer the fit along its other axis.
        radius=(err/3.5)**2 if offsets is None else np.sum((err/5)**2,axis=2,keepdims=True)
        err/=np.sqrt(.5+.5*np.sqrt(1+radius))
        reach=np.linalg.norm(x[:,22:28].reshape(len(F),2,3)-pts[:,7:9],axis=-1)
        clearance=np.maximum(.197-reach,0)/.022
        glove=grip*(x[:,25:28]-[.032,.138,-.102])/[.16,.056,.07]
        # Soft limits keep occluded limbs and pelvis in anatomical range.
        bounds=x[:,[8,9,10,11,12,13,28,29,30,31]]
        limit=(np.maximum(bounds-[.17,.86,.25,.06,.7,.45,.65,.35,.65,.65],0)+np.minimum(bounds-[-.17,.38,-.03,-1.42,-1.23,-.45,-.65,-.35,-.65,-.65],0))/.014
        terms=[err.reshape(len(F),-1),extra,clearance,glove,(x-mean)/sigma,limit]
        if tracks is not None:
            # A patch can move differently from the anatomical joint.
            # Bound its leverage if its reprojection disagrees.
            target,confidence=tracks
            tracking=(image-target)*(confidence*.20)[:,:,None]
            tracking/=np.sqrt(.5+.5*np.sqrt(1+np.sum((tracking/2.5)**2,axis=2,keepdims=True)))
            terms.append(tracking.reshape(len(F),-1))
        return np.hstack(terms)
    return fit_sequence(mean if seed is None else seed,curvature,residual)


def reconstruct(obs, hand):
    seed=solve(obs,hand)
    offsets=boot_offsets(seed,obs,hand)
    control=solve(obs,hand,seed,offsets)
    tracks=predictions(hand)
    adjusted=boot_offsets(control,obs,hand,tracks,offsets)
    return control,offsets,solve(obs,hand,control,adjusted,tracks),adjusted


def metrics(err):
    d=np.linalg.norm(err,axis=-1)
    d=d[np.isfinite(d)]
    return dict(count=len(d),median=round(float(np.median(d)),3),
                rms=round(float(np.sqrt(np.mean(d*d))),3))


def bake(x,obs,hand,offsets):
    pts,_=marked_skeleton(x,offsets)
    i,j=FLIP-START,CONTACT-START
    screen=project(x.round(6),pts.round(6))
    stats={k:metrics(screen-y) for k,y in [('anchors',hand),('all',obs)]}
    print(stats)
    data=dict(fps=24,sourceStart=START,first=i,contact=j,focal=FOCAL,stats=stats,
              shellOffsets=offsets.round(6).tolist(),
              space='metres, nose +X, up +Y, toe -Z',joints=NAMES,
              cameraVariables=['cx','cy','scale','azimuth','elevation'],
              camera=x[:,:5].round(6).tolist(),pelvisYZ=x[:,28:30].round(6).tolist(),
              neckZX=x[:,[31,30]].round(6).tolist(),
              boardZYX=x[:,[5,7,6]].round(6).tolist(),xyz=pts.round(6).tolist())
    (HERE/'solve.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
    # Match the existing 81-key transfer and game cadence. Suppress local
    # camera wobble before mapping the observed arc to one full turn.
    clean=gaussian_filter1d(x,1.65,axis=0)
    turn=gaussian_filter1d(clean[:,5],1.8)
    print('angles',turn[i],turn[j],'step range',np.diff(turn[i:j+1]).min(),np.diff(turn[i:j+1]).max())
    clean[:,5]=turn
    values=PchipInterpolator(F,clean)(np.linspace(FLIP,CONTACT,81))
    keys=values[:,5:].copy()
    keys[:,[25,26]]=keys[:,[26,25]]
    keys[:,0]=(keys[:,0]-keys[0,0])/(keys[-1,0]-keys[0,0])
    assert np.all(np.diff(keys[:,0])>0)
    keys=np.column_stack((keys,skeleton(values)[0][:,-1]))
    (HERE/'sample.json').write_text('[\n'+',\n'.join(json.dumps(row,separators=(',',':')) for row in keys.round(6).tolist())+'\n]\n')
    body=skeleton(clean)[0]
    arms=np.column_stack([clean[:,k:k+3]-body[:,7+s] for s in range(2) for k in (22+s*3,16+s*3)])
    # Keep the base channels intact for the inspector and BVH transfer.
    # Additional board-relative pelvis and neck angles let the head and
    # hips settle at different times. They are measured relative to the
    # fitted body model, not an absolute gaze or a second camera.
    recovery=np.column_stack((arms,clean[:,11:14],clean[:,8:11],clean[:,28:32]))[j-8:]
    (HERE/'exit.json').write_text(json.dumps(recovery.round(6).tolist(),separators=(',',':'))+'\n')


if __name__=='__main__':
    tracked=read('landmarks.csv')
    manual=read('anchors.csv')
    _,_,solution,offsets=reconstruct(tracked,manual)
    bake(solution,tracked,manual,offsets)
