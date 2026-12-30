"""Offline single-camera solve for the Skybound snowboard rig, board-local metres.

Input consists of manually digitised joint centres. Blank observations are
occluded and supply no pixel residual. The image coordinates alone cannot
identify depth. We solve camera and body together with assumed board
length, stance, bone lengths, soft pose bounds and temporal smoothness.
"""
from pathlib import Path
import csv
import json
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation
from scipy.interpolate import PchipInterpolator
from scipy.sparse import csr_matrix, kron, vstack, diags

HERE = Path(__file__).parent
NAMES = ['nose','tail','leadBoot','rearBoot','leadKnee','rearKnee','hip',
         'leadShoulder','rearShoulder','leadElbow','rearElbow','leadGlove','rearGlove','head']


def read():
    with (HERE / 'landmarks.csv').open() as stream:
        rows = list(csv.DictReader(stream))
    assert [int(row['frame']) for row in rows] == list(range(len(rows)))
    return np.array([[list(map(float, row[name].split())) if row[name] else
                      [np.nan, np.nan] for name in NAMES] for row in rows])


def mat(axes, angles):
    return Rotation.from_euler(axes, angles).as_matrix()


def apply(rotation, vector):
    return np.einsum('nij,nj->ni',rotation,vector) if np.ndim(vector)==2 else rotation@vector


def norm(v):
    return np.linalg.norm(v,axis=1)


def skeleton(x):
    # 8 camera and deck variables, 6 pelvis and trunk parameters, 2 knee
    # pole angles, 4 arm points and two angles each for the pelvis and neck.
    # The trunk approximates the curved spine.
    hip=x[:,8:11]
    chest=mat('YZX',x[:,[12,13,11]])
    lumbar=mat('YZX',.595*x[:,[12,13,11]]+[-.048,0,-.04])
    centre=hip+[0,.084,0]+apply(lumbar,[0,.165,0])
    # A rider can look ahead of the board, independently of chest flexion.
    neck=chest@mat('ZX',x[:,[31,30]])
    head=centre+apply(chest,[0,.188,0])+apply(neck,[.014,.161,-.012])+[0,.028,0]
    pelvis=mat('YZ',x[:,28:30])
    pts=np.empty((len(x),len(NAMES),3))
    pts[:,6]=hip
    pts[:,-1]=head
    extra=[]
    for k,s in enumerate((1,-1)):
        pts[:,k]=[.782*s,.075,0]
        # Boot observations are near the centre of the shell, below the
        # anatomical ankle. Rotate hip sockets independently of shoulders.
        pts[:,2+k]=[.285*s,.108,.015]
        ankle=np.array([.285*s,.17,.034])
        joint=hip+apply(pelvis,[.112*s,0,.004])
        axis=joint-ankle
        d=norm(axis)
        axis=axis/d[:,None]
        u=x[:,14+k]
        pole=np.column_stack((np.sin(u),0*u,-np.cos(u)))
        pole-=axis*(axis*pole).sum(1)[:,None]
        first=(d*d+.34**2-.41**2)/(2*d)
        height=np.sqrt(np.maximum(0,.34**2-first**2))
        pts[:,4+k]=ankle+first[:,None]*axis+pole*(height/norm(pole))[:,None]
        shoulder=pts[:,7+k]=centre+apply(chest,[.207*s,.143,.01])
        elbow=pts[:,9+k]=x[:,16+3*k:19+3*k]
        wrist=pts[:,11+k]=x[:,22+3*k:25+3*k]
        # Project a glove centre rather than a wrist onto the annotations.
        pts[:,11+k]=wrist+.085*(wrist-elbow)/np.maximum(.05,norm(wrist-elbow))[:,None]
        extra += [np.maximum(d-.746,0)/.006,
                  (norm(shoulder-elbow)-.292)/.013,
                  (norm(elbow-wrist)-.245)/.012,
                  np.maximum(norm(wrist-shoulder)-.526,0)/.01,
                  np.maximum(.13-norm(pts[:,4+k]-wrist),0)/.023]
    return pts,np.array(extra).T


def project(x,pts):
    # Camera follows the jump. X in the rider frame points toward the nose
    # (left in the footage), Y up from the deck, Z toward the heel edge.
    angles=x[:,[4,3,5,7,6]]*[-1,1,1,1,1]
    rot=mat('XY',angles[:,:2])@mat('ZYX',angles[:,2:])
    world=pts@rot.transpose(0,2,1)
    scale=x[:,None,2:3]
    return x[:,None,:2]-world[:,:,:2]*scale/(1+world[:,:,2:]*scale/358)


def initial(n):
    # Broad initialisation for a camera panning past an athlete. No
    # character keys or timing curves from another jump are used.
    i=np.arange(n)
    t=np.clip((i-1.5)/14,0,1)
    fold=np.sin(t*np.pi)**2
    x=np.zeros((n,32))
    x[:,0:2]=[270,145]
    x[:,2]=np.interp(i,[0,6,12,15,17,21],[50,67,102,110,107,68])
    x[:,3]=np.interp(i,[0,8,13,17,21],[.25,.08,-.23,-.9,-1.25])
    x[:,4]=-.16*np.sin(np.pi*t)
    x[:,5]=2*np.pi*t
    x[:,8:11]=np.column_stack((.05*fold,.80-.38*fold,.09+.07*fold))
    x[:,11]=-.34-.56*fold
    x[:,12]=-.35
    for k,s in enumerate((1,-1)):
        x[:,14+k]=.3*s
        x[:,16+3*k:19+3*k]=x[:,8:11]+[.42*s,.19,-.15]
        x[:,22+3*k:25+3*k]=x[:,8:11]+[.52*s,-.01,-.27]
    return x


def solve(obs):
    n=len(obs)
    mean=initial(n)
    pixels=np.array([2.4,2.4,3.5,3.5,4.2,4.2,4,4.5,4.5,4.5,4.5,3.8,3.8,3.4])
    sigma=np.array([130,130,18,.44,.32,.38,.52,.44,
                    .155,.128,.115,.42,.58,.35,.42,.42]+[.24]*12+[.31,.18,.39,.27])
    # Second differences in native frame units. Rotations stay unwrapped.
    curvature=np.array([13,14,4.5,.077,.055,.107,.122,.135,
                        .061,.076,.04,.148,.17,.132,.21,.21]+[.084]*6+[.115]*6+[.086,.068,.119,.108])
    # The leading glove and board overlap from 6 to 13. Treat sustained
    # contact as a soft depth cue. Its location along the edge is unknown.
    contact=np.interp(np.arange(n),[5,7,11,13,14],[0,1,1,.6,0])
    def residual(x):
        pts,extra=skeleton(x)
        reproj=np.nan_to_num(project(x,pts)-obs)/pixels[None,:,None]
        hand=(x[:,22:25]-[.465,.174,-.121])/[.095,.032,.052]
        return np.hstack([reproj.reshape(n,-1),extra,(x-mean)/sigma,hand*contact[:,None]])
    # Every per-frame residual depends only on its own variables.
    # Evaluate the finite differences in parallel across the frames.
    size=mean.shape[1]
    smooth=kron(diags([1.,-2.,1.],[0,1,2],shape=(n-2,n)),diags(1/curvature),format='csr')
    def cost(z):
        return np.r_[residual(z.reshape(n,-1)).ravel(),smooth@z]
    def jac(z):
        x=z.reshape(n,-1)
        base=residual(x)
        delta=1e-6
        blocks=np.empty((*base.shape,size))
        for j in range(size):
            displaced=x.copy()
            displaced[:,j]+=delta
            blocks[:,:,j]=(residual(displaced)-base)/delta
        indices=np.broadcast_to(np.arange(n*size).reshape(n,1,size),blocks.shape)
        local=csr_matrix((blocks.ravel(),indices.ravel(),np.arange(0,blocks.size+1,size)),
                         shape=(base.size,n*size))
        return vstack([local,smooth],format='csr')
    lo=[50,-80,28,-1.65,-.8,-.5,-1.1,-1.2,-.265,.359,-.03,-1.52,-1.58,-1,-.48,-1.12]+[-1.32,.045,-.82]*4+[-.68,-.40,-.78,-.62]
    hi=[480,360,176,1.65,.8,6.85,1.1,1.2,.265,.90,.31,.16,.65,1,1.12,.48]+[1.32,1.65,.57]*4+[.68,.40,.78,.62]
    result=least_squares(cost,mean.ravel(),jac=jac,bounds=(np.tile(lo,n),np.tile(hi,n)),
                         ftol=1e-7,x_scale='jac',max_nfev=115)
    return result.x.reshape(n,-1)


def bake(obs,x):
    pts,_=skeleton(x)
    error=norm((project(x,pts)-obs).reshape(-1,2))
    e=error[np.isfinite(error)]
    # Save the unconformed reconstruction separately for inspecting in a DCC.
    solved=dict(fps=15, space="metres, nose +X, up +Y, toe -Z", joints=NAMES,
                cameraVariables=["cx","cy","scale","azimuth","elevation"],
                camera=x[:,:5].round(6).tolist(),
                pelvisYZ=x[:,28:30].round(6).tolist(), neckZX=x[:,[31,30]].round(6).tolist(),
                boardZYX=x[:,[5,7,6]].round(6).tolist(), xyz=pts.round(6).tolist())
    (HERE/'solve.json').write_text(json.dumps(solved,separators=(',',':'))+'\n')
    # Use frame 1 through frame 16. The extra observations constrain the ends.
    # Bake shape-preserving interpolation *before* shipping. The 81 samples
    # do not increase the source frame rate or add new observations.
    t=np.linspace(0,1,81)
    a=np.minimum(t,1-t)/.105
    u=np.where(a<1,np.where(t<.5,.105*a*a*(2-a),1-.105*a*a*(2-a)),t)
    values=PchipInterpolator(np.arange(len(x)),x)(1+15*u)
    # Fitted arm trajectories relative to their shoulders, including
    # the balance correction following the first board contact.
    arms=np.column_stack([x[:,j:j+3]-pts[:,7+k]
                          for k in range(2) for j in (22+3*k,16+3*k)])
    # Keep trunk flexion through contact too. The pelvis follows the
    # separate on-snow acceleration and is not translated from image space.
    arms=np.column_stack((arms,x[:,11:14]))
    (HERE/'exit.json').write_text(json.dumps(arms[15:].round(6).tolist(),separators=(',',':'))+'\n')
    head=skeleton(values)[0][:,-1]
    keys=values[:,5:].copy()
    keys[:,[25,26]]=keys[:,[26,25]]  # neck Z then X, as in solve.json
    keys[:,0]=(keys[:,0]-keys[0,0])/(keys[-1,0]-keys[0,0])
    assert np.all(np.diff(keys[:,0])>0)
    keys=np.column_stack((keys,head))
    rows=[json.dumps(k,separators=(',',':')) for k in keys.round(6).tolist()]
    (HERE/'sample.json').write_text('[\n'+',\n'.join(rows)+'\n]\n')
    print(f'{len(e)} marked points, median {np.median(e):.2f} px, RMSE {np.sqrt(np.mean(e**2)):.2f} px')


if __name__=='__main__':
    observations=read()
    bake(observations,solve(observations))
