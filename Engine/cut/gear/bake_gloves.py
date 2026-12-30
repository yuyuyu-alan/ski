"""Fit the CC0 Toigo glove to the MPFB base, then bake one posed snow glove."""
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np


def obj(path):
    points, faces, groups = [], [], defaultdict(set)
    group = ''
    for line in path.read_text().splitlines():
        if line.startswith('v '):
            points.append(list(map(float, line.split()[1:4])))
        if line.startswith('g '):
            group = line.split()[1]
        if line.startswith('f '):
            face = [int(v.split('/')[0]) - 1 for v in line.split()[1:]]
            groups[group].update(face)
            for i in range(1, len(face)-1):
                faces.append([face[0], face[i], face[i+1]])
    return np.array(points), np.array(faces), groups


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t*t*(3-2*t)


def fit(folder):
    body, _, groups = obj(folder/'base.obj')
    rig = json.loads((folder/'rig.mixamo.json').read_text())['bones']
    asset = folder/'clothes/toigo_gloves_short'
    bind, faces, _ = obj(asset/'gloves_hand.obj')
    # MHCLO contains three body indices, three barycentric coefficients
    # and an offset in decimetres for each vertex of the fitted garment.
    lines = (asset/'toigo_gloves_short.mhclo').read_text().splitlines()
    start = lines.index('verts 0')+1
    rows = np.array([line.split() for line in lines[start:start+len(bind)]], float)
    scale = np.ones(3)
    for line in lines[:start]:
        if '_scale ' in line:
            axis, i, j, value = line.split()
            a = 'xyz'.index(axis[0])
            scale[a] = abs(body[int(i),a]-body[int(j),a])/float(value)
    glove = (body[rows[:,:3].astype(int)] * rows[:,3:6,None]).sum(1) + rows[:,6:]*scale
    keep = glove[:,0] > 0
    faces = np.cumsum(keep)[faces[keep[faces].all(axis=1)]] - 1

    def joint(name):
        anchor = rig['mixamorig:LeftHand'+name]['head']
        ids = anchor['vertex_indices'] if anchor['strategy']=='MEAN' else list(groups[anchor['cube_name']])
        return body[ids].mean(0)

    wrist = joint('')
    vertical = unit(wrist-joint('Middle1'))
    inward = unit(np.cross(vertical, joint('Pinky1')-joint('Index1')))
    forward = np.cross(inward, vertical)
    frame = np.column_stack((-inward, vertical, forward))

    def local(p):
        return (p-wrist) @ frame * [105, 105, 114] + [4, 0, -5]

    # Handedness changes when converting from the MPFB left palm to a
    # right palm facing the centre of the rider.
    p = local(glove[keep])
    faces = faces[:, ::-1].copy()
    normal = np.zeros_like(p)
    a, b, c = p[faces].transpose((1, 0, 2))
    for corner in faces.T:
        np.add.at(normal, corner, np.cross(b-a, c-a))
    normal = unit(normal)
    # Loft the insulation over the palm, tapering to avoid webs at the tips.
    palm = smooth((111+p[:,1])/40)
    p += normal * (2.35+5.15*palm[:,None])
    p[:,0] *= 1.18
    thumb = smooth((-p[:,2]-26)/22) * smooth((-p[:,0]-9)/18) * smooth((134+p[:,1])/19)
    p[:,2] += 10*thumb
    # Tuck the wrist inside the elastic cuff, leaving the lower thumb mobile.
    p[:,[0,2]] *= (.82+.18*smooth((-p[:,1]-31)/24))[:,None]

    # Bend each finger a little at the three actual knuckle lines. The
    # thumb already opposes the palm, so its joints retain their MPFB pose.
    names = ['Index', 'Middle', 'Ring', 'Pinky']
    knuckles = np.array([[local(joint(name+str(level))) for name in names] for level in range(1,4)])
    u = p[:,2]
    depth = -p[:,1]
    for row, flex in zip(knuckles[::-1], [.22, .38, .22]):
        cx = np.interp(u, row[:,2], row[:,0])
        cy = np.interp(u, row[:,2], row[:,1])
        angle = -flex * smooth((depth+cy+12)/24) * (1-thumb)
        x, y = p[:,0]-cx, p[:,1]-cy
        p[:,0] = cx+x*np.cos(angle)-y*np.sin(angle)
        p[:,1] = cy+x*np.sin(angle)+y*np.cos(angle)
    # Relax isolated creases at the webbing before rounding the shell.
    neighbors = np.vstack([faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]]])
    neighbors = np.vstack([neighbors,neighbors[:,::-1]])
    degree = np.bincount(neighbors[:,0])
    average = np.zeros_like(p)
    for _ in range(2):
        average[:] = 0
        np.add.at(average, neighbors[:,0], p[neighbors[:,1]])
        p = p*.72 + average/degree[:,None]*.28
    return p, faces, normal, depth


def bake(folder):
    p, faces, normals, depth = fit(folder)
    points = []
    triangles = faces.tolist()

    def vertex(x, y, z, color, shade=1):
        points.append([round(x*10), round(y*10), round(z*10), color, round(100*shade)])
        return len(points)-1

    for (x,y,z), n, d in zip(p, normals, depth):
        color = 0 if n[0]>.12 else 1
        if d>103 and n[0]>.45:
            color = 8
        # Soft contact shading on the inner fingers and palm.
        vertex(x, y, z, color, .85+.2*abs(n[0]))

    def quad(a,b,c,d):
        triangles.extend([[a,b,c], [a,c,d]])

    # Contoured gauntlet, wrist cinch and contrasting edge piping.
    prev = None
    count = 20
    for y,rx,rz,color in [
        (-51,21,33,1),(-45,35,48,1),(-42,38,50,2),(-40,39,51,3),
        (-34,41,52,3),(-32,42,52,1),(-30,44,53,1),(-27,45,55,8),
        (-25,46,56,6),(-22,47,57,6),(-20,47,57,1),(-15,51,58,1),
        (-7,54,60,2),(3,56,60,3),(11,54,57,3),(16,43,49,1)
    ]:
        row=[]
        for j in range(count):
            t=2*np.pi*j/count
            row.append(vertex(rx*np.sin(t),y+2.2*np.cos(t),rz*np.cos(t),color))
        if prev:
            for j in range(count):
                quad(prev[j-1],prev[j],row[j],row[j-1])
        prev=row

    # Fold the open rim back towards the wrist underneath the sleeve.
    rim = []
    for j in range(count):
        t = 2*np.pi*j/count
        rim.append(vertex(20*np.sin(t),0,23*np.cos(t),1))
    for j in range(count):
        quad(prev[j-1],prev[j],rim[j],rim[j-1])

    # Shaped overlays follow the actual dorsal surface. Intersect a ray
    # parallel to X at every patch sample and take its outermost hit.
    a,b,c = p[faces].transpose((1,0,2))
    e,f = b-a,c-a
    det=e[:,1]*f[:,2]-e[:,2]*f[:,1]

    def dorsal(y,z):
        u=((y-a[:,1])*f[:,2]-(z-a[:,2])*f[:,1])/det
        v=((z-a[:,2])*e[:,1]-(y-a[:,1])*e[:,2])/det
        valid=(u>=0)&(v>=0)&(u+v<=1)
        return np.max((a[:,0]+u*e[:,0]+v*f[:,0])[valid])

    def patch(cy,cz,h,w,rise,color,angle=0):
        rows=[]
        for i in range(5):
            v=i*.5-1
            row=[]
            for j in range(9):
                u=j*.25-1
                y=cy+v*h+angle*u*w
                z=cz+u*w*(1-.15*v**4)
                lift=rise-4.75*(v**6+u**8)
                row.append(vertex(dorsal(y,z)+lift,y,z,color,1-.35*(abs(v)==1)))
                if i and j:
                    quad(rows[-1][j-1],row[j-1],row[j],rows[-1][j])
            rows.append(row)

    patch(-62,-1,17,35,4.5,3,.15)
    patch(-85,0,8,35,3.8,8,.13)
    patch(-70,-3,1.9,16,7.9,7,.15)
    patch(-65,-3,1.4,16,7.9,6,.15)
    # Drop collapsed triangles if two corners coincide after quantization.
    v=np.array(points)[:,:3]
    t=np.array(triangles)
    a,b,c=v[t].transpose((1,0,2))
    t=t[np.any(np.cross(b-a,c-a),axis=1)]
    return {'points':np.array(points).ravel().tolist(), 'faces': t.ravel().tolist()}


if __name__ == '__main__':
    mesh=bake(Path(sys.argv[1]))
    Path(__file__).with_name('gloves.json').write_text(json.dumps(mesh,separators=(',',':'))+'\n')
