"""Recreate Wildcat's 2-D flow table from the corresponding local silent clip.

Use an unchanged copy of the 800 x 450 playback file and anchors.csv.
The frame numbers and crop refer to this specific edit. No footage is
downloaded or redistributed. Checking the file identifies the observations,
not the camera's recording rate.
"""
import argparse
import csv
import hashlib
from pathlib import Path

import cv2
import numpy as np
from scipy.ndimage import map_coordinates

from fit import F, NAMES, START, HERE, read

FILE = 'f1f7f642c039e9db8440531a8124496aabeb66c23abe094b57ced6fdece3a178'
LEFT, RIGHT = 240, 660


def frames(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != FILE:
        raise ValueError('The frames must match the annotated file in CREDITS.txt')
    reader = cv2.VideoCapture(str(path))
    strip = []
    try:
        for n in range(F[-1]+1):
            ok, frame = reader.read()
            if not ok or frame.shape != (450, 800, 3):
                raise ValueError(f'Unexpected image at frame {n}')
            if n >= F[0]:
                strip.append(cv2.cvtColor(frame[:, LEFT:RIGHT], cv2.COLOR_BGR2GRAY))
    finally:
        reader.release()
    return strip


def walk(strip, start, end, points):
    """Advance visible joint centres by bilinear sampling of dense flow."""
    step = 1 if start < end else -1
    x = points.copy()
    path = []
    for i in range(start, end, step):
        flow = cv2.calcOpticalFlowFarneback(
            strip[i], strip[i+step], None, .5, 4, 21, 4, 5, 1.1, 0)
        loc = (x - [LEFT, 0]).T[::-1]
        x += np.array([map_coordinates(ch, loc, order=1, mode='nearest')
                       for ch in flow.transpose(2, 0, 1)]).T
        path.append(x.copy())
    return np.array(path[:-1])


def fill(strip, anchors):
    keys = np.flatnonzero(np.isfinite(anchors).any(axis=(1, 2)))
    table = anchors.copy()
    for i, j in zip(keys, keys[1:]):
        if j == i+1:
            continue
        a = walk(strip, i, j, anchors[i])
        b = walk(strip, j, i, anchors[j])[::-1]
        weight = np.arange(1, j-i)[:, None, None] / (j-i)
        # A missing endpoint stays unknown. Drop inconsistent tracks
        # rather than steering the 3-D fit towards the background snow.
        values = a*(1-weight) + b*weight
        values[np.linalg.norm(a-b, axis=-1) > 11] = np.nan
        table[i+1:j] = values
    return table.round(2)


def catch_paths(strip, anchors):
    """Track patches from one labelled frame without reading any target label.

    A point must close the optical-flow loop on *every* hop. Reject patches
    supported by fewer than four samples or containing mixed motion.
    """
    # Track a small patch around each mark, using a template pyramid.
    patch=np.array([(i,j) for i in (-4,0,4) for j in (-4,0,4)],np.float32)
    cfg=dict(winSize=(17,17),maxLevel=2,minEigThreshold=.00008,
             criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT,24,.02))
    for f in range(80,107):
        i=f-START
        indices=np.flatnonzero(np.isfinite(anchors[i,:,0]))
        if not len(indices):
            continue
        centre=anchors[i,indices]-[LEFT,0]
        start=(centre[:,None,:]+patch).astype(np.float32).reshape(-1,2)
        for step in (-1,1):
            points=start
            valid=np.ones(len(start),bool)
            for span in range(1,4):
                j=i+step*span
                if F[j]<80 or F[j]>106:break
                a,b=strip[j-step],strip[j]
                nxt,ok,err=cv2.calcOpticalFlowPyrLK(a,b,points,None,**cfg)
                back,ret,_=cv2.calcOpticalFlowPyrLK(b,a,nxt,None,**cfg)
                valid&=(ok[:,0]==1)&(ret[:,0]==1)&(err[:,0]<18)&(np.linalg.norm(back-points,axis=1)<1.25)
                points=nxt
                for index,joint in enumerate(indices):
                    k=slice(index*len(patch),(index+1)*len(patch))
                    shifts=(points[k]-start[k])[valid[k]]
                    if len(shifts)<4:continue
                    move=np.median(shifts,axis=0)
                    spread=np.median(np.linalg.norm(shifts-move,axis=1))
                    if spread>2:continue
                    yield [f,F[j],NAMES[joint],*(f'{v:.2f}' for v in move),len(shifts),f'{spread:.2f}']


def check_paths(strip, anchors, output):
    import io
    table=io.StringIO()
    writer=csv.writer(table,lineterminator='\n')
    writer.writerow(['source','target','joint','dx','dy','kept','spread'])
    paths=list(catch_paths(strip,anchors))
    writer.writerows(paths)
    data=table.getvalue()
    if output:
        with output.open('x',newline='') as out:
            out.write(data)
    elif data!=(HERE/'tracks.csv').read_text():
        raise ValueError('Motion measurements differ from tracks.csv')
    print(f'{len(paths)} patch displacements')
    # Re-track each fold from scratch with the labels actually absent.
    # This checks that discarding paths by source frame in fit.py is
    # sufficient even when a path traverses an unlabelled frame.
    from validate import FOLDS
    for name, groups in FOLDS.items():
        for group in groups:
            masked=anchors.copy()
            masked[np.isin(F,group)]=np.nan
            expected=[row for row in paths if row[0] not in group]
            if list(catch_paths(strip,masked))!=expected:
                raise ValueError(f'Unexpected dependence on a removed label in {name}')
    print('Tracking without withheld labels verified')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video', type=Path)
    parser.add_argument('--output', type=Path,
                        help='write a separate CSV instead of checking the included table')
    parser.add_argument('--motion-output', type=Path,
                        help='write the short baseline tracks to a new CSV instead of checking them')
    args = parser.parse_args()
    cv2.setNumThreads(1)
    strip=frames(args.video)
    anchors=read('anchors.csv')
    check_paths(strip,anchors,args.motion_output)
    points=fill(strip,anchors)
    if args.output:
        with args.output.open('x', newline='') as out:
            writer = csv.writer(out, lineterminator='\n')
            writer.writerow(['frame', *NAMES])
            for frame, row in zip(F, points):
                writer.writerow([frame, *(f'{x:g} {y:g}' if np.isfinite(x) else ''
                                           for x, y in row)])
    else:
        np.testing.assert_array_equal(points, read('landmarks.csv'))
        print(f'{len(points)} poses, {np.isfinite(points[:,:,0]).sum()} image observations verified')


if __name__ == '__main__':
    main()
