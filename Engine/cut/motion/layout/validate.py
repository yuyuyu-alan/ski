"""Validate the saved projection and refit three gaps in the same clip.

Run with OPENBLAS_NUM_THREADS=1 python3 -B validate.py. No files are written.
"""
import json

import numpy as np

from reconstruct import (FOCAL, FRAMES, HERE, NAMES, START, TOUCH, marks,
                         metrics, project, skeleton, solve)


def check_saved(anchors, tracks):
    hand = np.isfinite(anchors[..., 0])
    visible = np.isfinite(tracks[..., 0])
    assert hand.sum() == 496 and visible.sum() == 2736
    cycle=np.genfromtxt(HERE/'cycle.csv',delimiter=',',skip_header=1)
    np.testing.assert_array_equal(cycle[:,0],FRAMES)
    np.testing.assert_array_equal(np.isfinite(cycle[:,1:]),visible & ~hand)
    assert np.nanmin(cycle[:,1:])>=0 and np.nanmax(cycle[:,1:])<=11
    np.testing.assert_array_equal(tracks[hand], anchors[hand])
    np.testing.assert_array_equal(FRAMES[~visible.any(axis=1)], [450])
    print('496 hand marks included in 2736 observations. Only f450 has no observations.')

    data = json.loads((HERE / 'solve.json').read_text())
    assert data['sourceStart'] == START and data['contact'] == TOUCH - START
    assert data['joints'] == NAMES and data['focal'] == FOCAL
    # project() reads board angles in Z, X, Y column order.
    board = np.asarray(data['boardZYX'])
    camera = np.column_stack((data['camera'], board[:, [0, 2, 1]]))
    screen = project(camera, np.asarray(data['xyz']))
    assert screen.shape == tracks.shape and np.isfinite(screen).all()
    for name, obs in [('anchors', anchors), ('all', tracks)]:
        result = metrics(screen - obs)
        assert result == data['stats'][name], (result, data['stats'][name])
        print(f'Saved projection, {name} (px):', result)


def holdout(anchors, tracks):
    # Quarter, half and three-quarter times from the first frame to touch.
    centres = START + np.arange(1, 4) * (TOUCH - START) // 4
    rows = centres - START
    # Remove both adjacent six-frame intervals, including their endpoints.
    # No optical-flow track seeded at a scored anchor should survive.
    mask = (np.abs(FRAMES[:, None] - centres) <= 6).any(axis=1)
    assert mask.sum() == 39
    assert np.isfinite(anchors[rows[:, None] + [-6, 0, 6], :, 0]).any(axis=-1).all()
    train = tracks.copy()
    train[mask] = np.nan
    print(f'Masked {mask.sum()} frames and {np.isfinite(tracks[mask, :, 0]).sum()} observations.')
    fitted = solve(train)  # Fresh fit from the original priors, never the saved solution.
    prediction = project(fitted, skeleton(fitted)[0])[rows]
    assert np.isfinite(prediction).all()
    errors = prediction - anchors[rows]
    for frame, error in zip(centres, errors):
        print(f'Hand marks at f{frame} (px):', metrics(error))
    print('Pooled held-out hand marks (px):', metrics(errors))
    print('Same-clip 2D interpolation with shared camera and pose priors. '
          'This cannot verify depth, true capture rate or accuracy on other shots.')


if __name__ == '__main__':
    manual = marks('anchors.csv')
    observations = marks('landmarks.csv')
    check_saved(manual, observations)
    holdout(manual, observations)
