"""从视频离线提取 MediaPipe 姿态关键点（画面坐标 + 模型三维坐标），供 pose-smoothing-bench.mjs 对比平滑算法。

用法（在 apps/platform 下）：
    python scripts/engine/extract-landmarks.py <lite|full> <输出目录> <视频1.mp4> [视频2.mp4 ...]

输出 <输出目录>/<视频名>.<lite|full>.json：{w, h, fps, frames: [[毫秒, 33×[x,y,z,可见度] 或 null, 33×[x,y,z,可见度] 或 null], ...]}
模型用仓库自带的 public/models/pose_landmarker_<lite|full>.task，VIDEO 模式，与网页端一致。
真人视频得到的关键点只留在本机，不提交到仓库。
"""
import json
import os
import sys
import time

import cv2
import mediapipe as mp
from mediapipe.tasks.python import BaseOptions, vision

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, '..', '..', 'public', 'models', 'pose_landmarker_%s.task')


def points(result):
    if not result:
        return None
    return [[round(p.x, 5), round(p.y, 5), round(p.z, 5), round(p.visibility, 3)] for p in result[0]]


def main():
    kind, out_dir, videos = sys.argv[1], sys.argv[2], sys.argv[3:]
    os.makedirs(out_dir, exist_ok=True)
    with open(MODEL % kind, 'rb') as handle:
        model = handle.read()
    for video in videos:
        name = os.path.splitext(os.path.basename(video))[0]
        landmarker = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_buffer=model), running_mode=vision.RunningMode.VIDEO))
        capture = cv2.VideoCapture(video)
        fps = capture.get(cv2.CAP_PROP_FPS)
        width, height = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)), int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
        frames, index, started = [], 0, time.time()
        while True:
            ok, image = capture.read()
            if not ok:
                break
            timestamp = round(index * 1000 / fps)
            index += 1
            result = landmarker.detect_for_video(
                mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(image, cv2.COLOR_BGR2RGB)), timestamp)
            frames.append([timestamp, points(result.pose_landmarks), points(result.pose_world_landmarks)])
        landmarker.close()
        with open(os.path.join(out_dir, '%s.%s.json' % (name, kind)), 'w') as handle:
            json.dump({'w': width, 'h': height, 'fps': fps, 'frames': frames}, handle)
        missing = sum(frame[1] is None for frame in frames)
        print(name, kind, len(frames), 'frames,', missing, 'without pose,',
              round((time.time() - started) / max(1, len(frames)) * 1000, 1), 'ms/frame')


if __name__ == '__main__':
    main()
