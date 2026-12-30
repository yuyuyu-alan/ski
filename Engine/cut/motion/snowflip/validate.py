"""Check a reproducible, unseen subset of the manual image annotations.

This measures prediction on the same clip, including the known camera
sequence. It cannot establish accuracy in 3D or on another athlete.
Run alongside lift.py. No files are modified.
"""
import numpy as np
from lift import read, solve, project, skeleton


def holdout(observations):
    frame, joint = np.indices(observations.shape[:2])
    mask = ((3*frame+2*joint) % 9 == 1) & np.isfinite(observations[:, :, 0])
    training = observations.copy()
    training[mask] = np.nan
    fitted = solve(training)
    image = project(fitted, skeleton(fitted)[0])
    residual = np.linalg.norm((image-observations)[mask], axis=1)
    if not np.all(np.isfinite(residual)):
        raise ValueError('A projected point was non-finite')
    return len(residual), np.median(residual), np.sqrt(np.mean(residual**2))


if __name__ == '__main__':
    count, median, rms = holdout(read())
    print(f'{count} held-out points, median {median:.2f} px, RMS {rms:.2f} px')
