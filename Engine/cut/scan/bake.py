"""Extract snow gear and retopologize the static scan for mobile GPU skinning."""
import json, hashlib, struct, sys, pathlib
import numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter

def read(file):
    data = pathlib.Path(file).read_bytes()
    if hashlib.sha256(data).hexdigest() != 'bac137ffbfcb00f95405d1f2dc3d4f7564c89e677b369ee7070ac99102d4af47':
        raise ValueError('Unexpected scan version. See CREDITS.txt.')
    size, = struct.unpack_from('<I',data,12)
    gltf = json.loads(data[20:20+size])
    def stream(index):
        a = gltf['accessors'][index]
        off = gltf['bufferViews'][a['bufferView']]['byteOffset']+a.get('byteOffset',0)
        return np.frombuffer(data,'<f4',a['count']*3,28+size+off).reshape(-1,3)
    return np.vstack([stream(k) for k in [0,4,8]]).astype(float)

# Landmarks on the standing, clothed mannequin in scanner coordinates (mm).
# For each station: elevation, centre X and Y, lateral and sagittal radii.
# Separate centrelines let us open the armpit and inseam for articulation.
stations = {
 'shell': [[963,-39,-77,193,146],[1030,-42,-76,190,147],[1130,-44,-69,174,146],
           [1210,-41,-63,161,146],[1320,-36,-63,174,145],[1420,-26,-55,184,135],
           [1490,-20,-42,178,116],[1530,-14,-27,134,100]],
 'leftArm': [[958,-233,-229,47,54],[1050,-225,-222,52,59],[1150,-222,-186,54,58],
             [1210,-216,-156,63,72],[1270,-210,-133,59,66],[1370,-200,-96,53,63],
             [1480,-196,-73,51,62],[1530,-190,-54,45,57]],
 'rightArm': [[958,193,-108,48,60],[1050,194,-91,49,58],[1150,190,-71,55,61],
              [1210,178,-63,58,71],[1270,174,-58,62,67],[1370,176,-34,55,61],
              [1480,165,-20,53,65],[1530,151,-10,42,54]],
 'leftLeg': [[230,-169,-15,69,91],[350,-165,-16,81,90],[490,-150,-23,85,82],
             [550,-139,-38,77,96],[665,-134,-79,70,92],[792,-139,-84,84,102],
             [880,-135,-78,88,102],[955,-133,-80,93,109]],
 'rightLeg': [[230,121,-18,65,87],[350,109,-14,76,94],[490,90,-39,77,87],
               [550,77,-46,76,92],[665,57,-67,78,93],[792,51,-68,84,101],
               [880,49,-67,88,106],[955,41,-65,91,116]]
}

def retopology(name, table, vertices):
    key, *tracks = np.transpose(table)
    outer = name=='shell'
    steps = 64 if outer else 32
    rows = 56 if outer or name.endswith('Arm') else 72
    x,z,h = vertices.T
    x0,z0,w,d = [np.interp(h,key,c) for c in tracks]
    # Transform into the board-space bind pose, neutralizing the scan's
    # upper-body twist. Record signed variation from an elliptical fit.
    angle = .27 if outer else .1
    q,u = x-x0,z-z0
    a,b = np.cos(angle), np.sin(angle)
    i,j = (a*q+b*u)/w,(a*u-b*q)/d
    r = np.hypot(i,j)
    ok = (h>=key[0]-7)&(h<=key[-1]+6)&(r>.67)&(r<1.32)
    radius = (w+d).mean()/2
    search = cKDTree(np.column_stack([radius*i[ok]/r[ok],radius*j[ok]/r[ok],h[ok]]))
    t = np.arange(steps)*2*np.pi/steps
    y = np.linspace(key[0],key[-1],rows+1)
    theta,height = np.meshgrid(t,y)
    grid = np.stack([radius*np.sin(theta),radius*np.cos(theta),height],axis=-1)
    dist,ids = search.query(grid,k=12)
    influence = np.exp(-.5*(dist/7)**2)
    profile = (influence*(r[ok][ids]-1)).sum(axis=-1)/(influence.sum(axis=-1)+.08)
    # Pad the underside of the sleeve where the arm joins the body.
    # Suppress outliers at the collar and at the crotch seam.
    if outer:
        profile *= 1-.72*np.clip((np.abs(np.sin(theta))-.8)*5,0,1)
    elif name.endswith('Arm'):
        sign = 1 if name=='rightArm' else -1
        profile *= 1-.85*np.clip(-sign*np.sin(theta)*1.4,0,1)
    profile = gaussian_filter(profile,[.55,.50],mode=['nearest','wrap'])
    detail = profile-gaussian_filter(profile,[1.9,1.4],mode=['nearest','wrap'])
    surface = 1+.82*profile+1.06*detail
    width,depth = [np.interp(y,key,c) for c in tracks[-2:]]
    # Quantize to 0.5 mm at 125 mm radius. No topology from the unused
    # balaclava, beanie or source texture is needed by the GPU.
    section = np.column_stack((width,depth,np.clip((surface-1)*250,-70,70), np.clip(700*detail,-45,32)))
    return np.round(section).astype(int).tolist()

if __name__=='__main__':
    scan = read(sys.argv[1])
    out = {name:retopology(name,table,scan) for name,table in stations.items()}
    pathlib.Path(__file__).with_name('profile.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
