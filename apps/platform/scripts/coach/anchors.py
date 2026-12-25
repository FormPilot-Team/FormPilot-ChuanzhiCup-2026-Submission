"""Measured joints of the coach's six key positions: public/assets/coach-<slug>.pose.json (highlights over the picture, reference
skeleton, picture acceptance in src/features/referencePose/definitions.ts).

  python scripts/coach/anchors.py [slug ...]        (numpy, opencv-python and mediapipe; not part of pnpm)

The figure has a large head, narrow shoulders and wide trousers; the light pose model of the live training misses it on some
pictures. So the full model measures here, on the picture widened to camera format, once as it is and once mirrored; the mean is kept.
"""
import datetime
import json
import sys
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision

PUBLIC = Path(__file__).resolve().parents[2] / 'public'
POSES = {
    'shoulder-rotation': 'shoulder_rotation.ROTATING', 'overhead-raise': 'overhead_raise.TOP', 'lateral-raise': 'lateral_raise.TOP',
    'step-jack': 'step_jack.LEFT_OPEN', 'squat': 'squat.BOTTOM', 'knee-raise': 'knee_raise.LEFT_TOP',
}
JOINTS = {
    'nose': 0, 'leftShoulder': 11, 'rightShoulder': 12, 'leftElbow': 13, 'rightElbow': 14, 'leftWrist': 15, 'rightWrist': 16,
    'leftHip': 23, 'rightHip': 24, 'leftKnee': 25, 'rightKnee': 26, 'leftAnkle': 27, 'rightAnkle': 28,
}
SWAP = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9] + [i + 1 if i % 2 else i - 1 for i in range(11, 33)]


def measure(model, picture):
    """33 joints (x, y, z in parts of the picture's size, visibility)."""
    height, width = picture.shape[:2]
    side = (height * 16 // 9 - width) // 2
    wide = cv2.copyMakeBorder(picture, 0, 0, side, side, cv2.BORDER_REPLICATE)
    full = wide.shape[1]
    found = []
    for mirrored in (False, True):
        view = np.ascontiguousarray((wide[:, ::-1] if mirrored else wide)[..., ::-1])
        joints = np.array([(p.x, p.y, p.z, p.visibility) for p in model.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=view)).pose_landmarks[0]])
        if mirrored:
            joints[:, 0] = 1 - joints[:, 0]
            joints = joints[SWAP]
        found.append(joints)
    joints = np.mean(found, axis=0)
    joints[:, 0] = (joints[:, 0] * full - side) / width
    joints[:, 2] *= full / width
    return joints


def main():
    options = vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_buffer=(PUBLIC / 'models/pose_landmarker_full.task').read_bytes()), running_mode=vision.RunningMode.IMAGE)
    with vision.PoseLandmarker.create_from_options(options) as model:
        for slug in sys.argv[1:] or POSES:
            asset = f'/assets/coach/moves/{slug}.webp'
            picture = cv2.imread(str(PUBLIC / asset[1:]))
            joints = measure(model, picture)
            anchor = {
                'schemaVersion': 1, 'asset': asset, 'image': {'width': picture.shape[1], 'height': picture.shape[0]}, 'canonicalPoseId': POSES[slug],
                'detector': 'MediaPipe Pose Landmarker Full', 'poseConfidence': round(float(joints[:, 3].mean()), 6), 'capturedAt': datetime.date.today().isoformat(),
                'landmarks': {name: dict(zip(('x', 'y', 'z', 'visibility'), (round(float(v), 6) for v in joints[index]))) for name, index in JOINTS.items()},
            }
            (PUBLIC / f'assets/coach-{slug}.pose.json').write_text(json.dumps(anchor, indent=2) + '\n', 'utf-8', newline='\n')
            print(slug, 'confidence', anchor['poseConfidence'], 'least visible', round(float(min(joints[i, 3] for i in JOINTS.values())), 3), flush=True)


main()
