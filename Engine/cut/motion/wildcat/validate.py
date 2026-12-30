"""Reproject the saved positions and compare masked fits on identical data."""
import json
import numpy as np
from fit import CONTACT, F, HERE, marked_skeleton, metrics, project, read, reconstruct

# These frames are replayed at 48 Hz. f98 is +166.7 ms and the next
# frame falls beyond 180 ms. Test each frame exactly once in the two
# catch folds, using the other parity for neighbouring pose constraints.
CATCH=np.arange(CONTACT,CONTACT+9)
FOLDS={
    'catch':[CATCH[::2],CATCH[1::2]],
    'control gaps':[[32,56,86,94]],
    'release and recovery':[[83,85,87,89,100,102,104]],
    'touchdown gap':[list(range(87,93))],
}


def masked(a,b,rows,frames):
    # Mask before both the pose and marker fits. Also remove every
    # intermediate optical flow point that used a withheld endpoint.
    keep=b.copy()
    hand=a.copy()
    centres=[]
    for f in frames:
        i=np.flatnonzero(F[rows]==f)[0]
        keep[rows[i-1]+1:rows[i+1]]=np.nan
        hand[rows[i]]=np.nan
        centres.append(rows[i])
    # Both passes see the same subset of the original marks. predictions()
    # rejects every new path whose origin has been removed in hand.
    assert np.isnan(keep[centres]).all() and np.isnan(hand[centres]).all()
    old,previous,new,offsets=reconstruct(keep,hand)
    def errors(x,shift):
        screen=project(x,marked_skeleton(x,shift)[0])
        return screen[centres]-a[centres]
    return errors(old,previous),errors(new,offsets)


def report(label,folds):
    control,updated=[np.concatenate(seq) for seq in zip(*folds)]
    for group,start in [('all',0),('body',4)]:
        print(label,group,'v3.0',metrics(control[:,start:]),'v3.1',metrics(updated[:,start:]))
    if label=='catch':
        assert metrics(updated)['rms']<metrics(control)['rms']


def validate():
    a=read('anchors.csv')
    b=read('landmarks.csv')
    rows=np.flatnonzero(np.isfinite(a).any(axis=(1,2)))
    assert len(rows)==52 and len(b)==99
    known=np.isfinite(a)
    assert known.sum()==1238 and np.isfinite(b).sum()==2070
    np.testing.assert_array_equal(a[known],b[known])
    saved=json.loads((HERE/'solve.json').read_text())
    x=np.column_stack((saved['camera'],np.array(saved['boardZYX'])[:,[0,2,1]]))
    pts=np.array(saved['xyz'])
    # The boot markers may move relative to their nominal location only
    # once for the whole fit. The rest of the board must remain rigid.
    nominal=np.array([[.285,.108,.015],[-.285,.108,.015]])
    np.testing.assert_allclose(pts[0,2:4]-nominal,saved['shellOffsets'],atol=1e-6)
    assert np.all(pts[:,:4]==pts[0,:4])
    # Arm lengths are soft constraints in the reconstruction. The final
    # point at each hand is 85 mm beyond the wrist, along the forearm.
    for start,length in ((7,.292),(9,.245+.085)):
        arm=pts[:,start+2:start+4]-pts[:,start:start+2]
        assert np.max(np.mean(np.abs(np.linalg.norm(arm,axis=2)-length),axis=0))<.004
    pix=project(x,pts)
    for key,marks in [('anchors',a),('all',b)]:
        result=metrics(pix-marks)
        print(key,result)
        assert result==saved['stats'][key]
    visible=(pix-a)[np.isin(F,CATCH)]
    print('catch fit',metrics(visible),'body',metrics(visible[:,4:]))
    for name,groups in FOLDS.items():
        report(name,[masked(a,b,rows,group) for group in groups])


if __name__=='__main__':
    validate()
