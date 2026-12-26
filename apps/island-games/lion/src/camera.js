/** 本地优先识别依赖、摄像头与姿态特征。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.updatePreviewStatus = function updatePreviewStatus() {
    const state =
      $game.G.inputMode === 'REAL_CAMERA' && $game.CAM.status === 'ready'
        ? 'REAL_CAMERA'
        : $game.G.wantCam && $game.CAM.status === 'loading'
          ? 'CAMERA_LOADING'
          : $game.G.wantCam && $game.CAM.status === 'failed'
            ? 'CAMERA_ERROR'
            : 'SIMULATED_INPUT';
    const cls =
      state === 'REAL_CAMERA'
        ? 'cam'
        : state === 'SIMULATED_INPUT'
          ? 'sim'
          : state === 'CAMERA_LOADING'
            ? 'loading'
            : 'error';
    $game.previewEls.status.textContent = $game.G.debug
      ? state
      : {
          REAL_CAMERA: '体感已连接',
          SIMULATED_INPUT: '键盘游玩',
          CAMERA_LOADING: '正在连接',
          CAMERA_ERROR: '连接失败',
        }[state];
    $game.previewEls.status.className = cls;
    // 视频预览不依赖姿态识别结果：模型加载中、追踪丢失时仍显示实时人像。
    const liveVideo =
      $game.CAM.video.readyState >= 2 &&
      $game.CAM.video.videoWidth > 0 &&
      $game.CAM.stream &&
      $game.CAM.stream.getVideoTracks().some((track) => track.readyState === 'live');
    $game.previewEls.placeholder.innerHTML =
      state === 'CAMERA_LOADING'
        ? '正在连接摄像头和动作识别…<br>请确认浏览器权限与网络'
        : state === 'CAMERA_ERROR'
          ? '摄像头暂未连接<br>可先用键盘游玩'
          : state === 'REAL_CAMERA'
            ? '正在等待摄像头画面…'
            : '摄像头未启用<br>键盘可直接游玩';
    $game.previewEls.placeholder.style.display = liveVideo ? 'none' : 'flex';
  };

  $game.drawPosePreview = function drawPosePreview() {
    const c = $game.previewCtx,
      w = $game.previewEls.canvas.clientWidth || 260,
      h = $game.previewEls.canvas.clientHeight || 195;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (
      $game.previewEls.canvas.width !== Math.floor(w * dpr) ||
      $game.previewEls.canvas.height !== Math.floor(h * dpr)
    ) {
      $game.previewEls.canvas.width = Math.floor(w * dpr);
      $game.previewEls.canvas.height = Math.floor(h * dpr);
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const pts = $game.CAM.sm,
      isStable = (i) => pts[i] && pts[i].state === 'STABLE';
    if ($game.previewEls.overlay.checked) {
      // 使用与 object-fit:contain 相同的尺寸和偏移，骨骼准确叠在人像上。
      const vw = $game.CAM.video.videoWidth || 640,
        vh = $game.CAM.video.videoHeight || 480;
      const fit = Math.min(w / vw, h / vh),
        dw = vw * fit,
        dh = vh * fit;
      const ox = (w - dw) / 2,
        oy = (h - dh) / 2,
        px = (p) => ox + p.x * dw,
        py = (p) => oy + p.y * dh;
      if ($game.previewEls.raw.checked && $game.CAM.rawPoints) {
        c.fillStyle = 'rgba(255,75,75,.8)';
        for (const i of $game.KP) {
          const p = $game.CAM.rawPoints[i];
          if (p && p.state === 'STABLE') {
            c.beginPath();
            c.arc(px(p), py(p), 2, 0, Math.PI * 2);
            c.fill();
          }
        }
      }
      c.lineWidth = 1.5;
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(111,255,193,.56)';
      for (const [a, b] of $game.POSE_CONNECTIONS) {
        if (!isStable(a) || !isStable(b)) continue;
        c.beginPath();
        c.moveTo(px(pts[a]), py(pts[a]));
        c.lineTo(px(pts[b]), py(pts[b]));
        c.stroke();
      }
      for (const i of $game.KP) {
        const p = pts[i];
        if (!p || p.state === 'LOST') continue;
        c.fillStyle = isStable(i) ? '#9bffd2' : 'rgba(255,190,120,.6)';
        c.beginPath();
        c.arc(px(p), py(p), 2.2, 0, Math.PI * 2);
        c.fill();
      }
    }
    $game.previewEls.tracking.textContent = $game.G.debug
      ? $game.CAM.tracking
      : $game.G.inputMode !== 'REAL_CAMERA'
        ? '未启用体感'
        : {
            TRACKING_OK: '姿态清晰',
            TRACKING_UNSTABLE: '请放慢动作',
            TRACKING_LOST: '请回到画面中央',
          }[$game.CAM.tracking] || '等待站位';
    $game.previewEls.tracking.className =
      $game.CAM.tracking === 'TRACKING_OK'
        ? 'cam'
        : $game.CAM.tracking === 'TRACKING_UNSTABLE'
          ? 'loading'
          : 'error';
    $game.previewEls.smooth.textContent =
      'α ' + $game.CAM.smoothAlpha.toFixed(2) + ' · 死区 ' + $game.CAM.jitterPx.toFixed(1) + 'px';
  };

  $game.withTimeout = function withTimeout(p, ms, msg) {
    let timer;
    return Promise.race([
      p,
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error(msg)), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  };

  $game.setCameraFailure = function setCameraFailure(e) {
    $game.CAM.status = 'failed';
    $game.CAM.error = $game.cameraErrorText(e);
    $game.updatePreviewStatus();
    if ($game.CAM.landmarker) {
      try {
        $game.CAM.landmarker.close();
      } catch (_) {}
      $game.CAM.landmarker = null;
    }
    $game.stopCameraStream();
    $game.setInputMode('SIMULATED_INPUT');
    $game.G.wantCam = true;
    $game.updatePreviewStatus();
    $game.toast('摄像头未连接：' + $game.CAM.error + ' 可先使用键盘游玩，也可在入口重试。', 7000);
  };

  $game.getCameraStream = function getCameraStream(constraints, ms) {
    let expired = false,
      timer;
    const request = navigator.mediaDevices.getUserMedia(constraints).then((stream) => {
      if (expired) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error('摄像头授权返回过晚，请再次尝试');
      }
      return stream;
    });
    return Promise.race([
      request,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new Error('摄像头授权等待超时'));
        }, ms);
      }),
    ]).finally(() => clearTimeout(timer));
  };

  $game.waitForVideoReady = function waitForVideoReady(video, ms) {
    // Some Chromium builds dispatch loadedmetadata between srcObject assignment
    // and the first awaited play(). Register listeners before play() and also
    // accept an already populated readyState/videoWidth.
    if (video.readyState >= 1 && video.videoWidth > 0 && video.videoHeight > 0)
      return Promise.resolve();
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        video.removeEventListener('loadedmetadata', onMeta);
        video.removeEventListener('canplay', onCanPlay);
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('error', onError);
        err ? reject(err) : resolve();
      };
      const onMeta = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) finish();
      };
      const onCanPlay = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) finish();
      };
      const onPlaying = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) finish();
      };
      const onError = () => finish(new Error('摄像头视频流无法解码'));
      const timer = setTimeout(() => finish(new Error('等待摄像头画面超时')), ms);
      video.addEventListener('loadedmetadata', onMeta);
      video.addEventListener('canplay', onCanPlay);
      video.addEventListener('playing', onPlaying);
      video.addEventListener('error', onError);
      // Re-check after listeners are attached to cover a synchronous metadata update.
      onMeta();
    });
  };

  $game.stopCameraStream = function stopCameraStream() {
    if ($game.CAM.stream) $game.CAM.stream.getTracks().forEach((t) => t.stop());
    $game.CAM.stream = null;
    $game.CAM.ready = false;
    $game.CAM.pose = null;
    $game.CAM.F.valid = false;
    try {
      $game.CAM.video.pause();
      $game.CAM.video.srcObject = null;
    } catch (_) {}
  };

  $game.cameraErrorText = function cameraErrorText(e) {
    const n = (e && e.name) || '',
      m = (e && e.message) || String(e);
    if (n === 'NotAllowedError' || n === 'SecurityError')
      return '摄像头权限被拒绝。请在浏览器地址栏的网站权限中允许摄像头后点“重试摄像头”。';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError')
      return '没有找到可用摄像头。请连接或启用摄像头后重试。';
    if (n === 'NotReadableError' || n === 'TrackStartError')
      return '摄像头正被其他应用占用，或设备暂不可读。关闭占用摄像头的应用后重试。';
    if (n === 'OverconstrainedError' || n === 'ConstraintNotSatisfiedError')
      return '摄像头不支持首选画面规格，正在使用兼容规格重试。';
    if (n === 'AbortError') return '摄像头启动被中断，请重试。';
    return m;
  };

  $game.createPoseLandmarker = async function createPoseLandmarker(
    api,
    fs,
    modelAssetBuffer,
    gpuMs,
    cpuMs,
  ) {
    // 低置信度配置用于遮挡、半截手臂和轻微模糊场景；动作层仍会用方向性与静态缓冲防误触。
    const make = (delegate) => ({
      baseOptions: { modelAssetBuffer, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.3,
      minPosePresenceConfidence: 0.25,
      minTrackingConfidence: 0.25,
    });
    try {
      return await $game.withTimeout(
        api.PoseLandmarker.createFromOptions(fs, make('GPU')),
        gpuMs,
        '姿态模型 GPU 初始化超时',
      );
    } catch (_) {
      return await $game.withTimeout(
        api.PoseLandmarker.createFromOptions(fs, make('CPU')),
        cpuMs,
        '姿态模型 CPU 初始化超时',
      );
    }
  };

  $game.fetchModelBuffer = async function fetchModelBuffer(url, ms) {
    const res = await $game.withTimeout(
      fetch(url, { cache: 'force-cache' }),
      ms,
      '姿态模型下载超时',
    );
    if (!res.ok) throw new Error('姿态模型下载失败 HTTP ' + res.status);
    const data = await $game.withTimeout(res.arrayBuffer(), ms, '姿态模型读取超时');
    if (!data || data.byteLength < 1000000) throw new Error('姿态模型文件不完整');
    return new Uint8Array(data);
  };

  $game.loadPoseModel = async function loadPoseModel(api, fs) {
    // 通过 fetch 取得二进制再传给 MediaPipe，避免浏览器对相对模型 URL
    // 的解析差异导致摄像头已经打开但姿态模型初始化失败。
    let lastErr = null;
    for (const [url, label, timeout] of [
      [$game.MP_MODEL_LOCAL, '本地模型', 8000],
      [$game.MP_MODEL, '官方模型', 180000],
    ]) {
      try {
        const buffer = await $game.fetchModelBuffer(url, timeout);
        return await $game.createPoseLandmarker(api, fs, buffer, 30000, 90000);
      } catch (e) {
        lastErr = e;
        console.warn(label + '不可用，继续尝试下一来源：', e);
      }
    }
    throw lastErr || new Error('姿态模型不可用');
  };

  $game.resetCameraMotion = function resetCameraMotion() {
    $game.CAM.motion = {
      lastT: 0,
      prevL: null,
      prevR: null,
      prevVL: 0,
      prevVR: 0,
      prevAL: 0,
      prevAR: 0,
      body: 0,
      prevBody: 0,
    };
  };

  $game.initCamera = async function initCamera() {
    if ($game.CAM.status === 'loading' || $game.CAM.status === 'ready') return;
    const generation = ($game.CAM.generation || 0) + 1;
    $game.CAM.generation = generation;
    const cancelled = () => generation !== $game.CAM.generation || !$game.G.wantCam;
    if ($game.CAM.landmarker) {
      try {
        $game.CAM.landmarker.close();
      } catch (_) {}
      $game.CAM.landmarker = null;
    }
    $game.CAM.sm = {};
    $game.CAM.pose = null;
    $game.CAM.rawPoints = null;
    $game.CAM.base = null;
    $game.CAM.lastVT = -1;
    $game.CAM.bad = 0;
    $game.CAM.raw = null;
    $game.CAM.tracking = 'TRACKING_LOST';
    $game.CAM.F = { valid: false, squat: 0, swingL: 0, swingR: 0, raise: -1 };
    $game.resetCameraMotion();
    $game.CAM.status = 'loading';
    $game.CAM.error = '';
    $game.G.wantCam = true;
    $game.updatePreviewStatus();
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        throw new Error('此环境无法连接摄像头；请检查浏览器与摄像头权限。');
      // 先请求宽松约束以兼容笔记本虚拟摄像头、USB 摄像头和低分辨率设备。
      try {
        const stream = await $game.getCameraStream(
          {
            video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          },
          20000,
        );
        if (cancelled()) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        $game.CAM.stream = stream;
      } catch (first) {
        if (first && ['OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(first.name)) {
          const stream = await $game.getCameraStream({ video: true, audio: false }, 15000);
          if (cancelled()) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          $game.CAM.stream = stream;
        } else throw first;
      }
      $game.CAM.video.autoplay = true;
      $game.CAM.video.muted = true;
      $game.CAM.video.playsInline = true;
      $game.CAM.video.setAttribute('autoplay', '');
      $game.CAM.video.setAttribute('muted', '');
      $game.CAM.video.setAttribute('playsinline', '');
      // Attach the readiness listeners before play(); otherwise Chromium can
      // deliver loadedmetadata before the old code starts waiting for it.
      $game.CAM.video.srcObject = $game.CAM.stream;
      const videoReady = $game.waitForVideoReady($game.CAM.video, 12000);
      try {
        await $game.CAM.video.play();
      } catch (playErr) {
        // A muted inline video should normally autoplay. If autoplay policy still
        // blocks it, retry once after explicitly muting and keep the real stream.
        $game.CAM.video.muted = true;
        await $game.CAM.video.play().catch(() => {
          throw playErr;
        });
      }
      await videoReady;
      if (cancelled()) return;
      if ($game.CAM.video.paused) await $game.CAM.video.play();
      let api = null,
        fs = null,
        cdnError = null;
      // 固定版本，先检查本地文件，缺失后使用 CDN。
      for (const base of [
        $game.MP_LOCAL_BASE,
        $game.MP_CDN,
        'https://unpkg.com/@mediapipe/tasks-vision@' + $game.MP_VER,
      ]) {
        try {
          if (
            base === $game.MP_LOCAL_BASE &&
            !(await fetch(base + '/vision_bundle.mjs', { method: 'HEAD' })).ok
          )
            continue;
          api = await $game.withTimeout(
            import(base + '/vision_bundle.mjs'),
            25000,
            'MediaPipe 脚本加载超时',
          );
          for (const wasmDir of [base + '/wasm']) {
            try {
              fs = await $game.withTimeout(
                api.FilesetResolver.forVisionTasks(wasmDir),
                25000,
                'MediaPipe WASM 加载超时',
              );
              break;
            } catch (e) {
              cdnError = e;
              fs = null;
            }
          }
          if (!fs) throw cdnError;
          if (base === $game.MP_LOCAL_BASE) {
            const checks = await Promise.all(
              [fs.wasmLoaderPath, fs.wasmBinaryPath].map((url) => fetch(url, { method: 'HEAD' })),
            );
            if (checks.some((response) => !response.ok))
              throw new Error('本地识别运行时不完整，尝试联网来源');
          }
          // Model creation also stays inside the fallback loop: a broken local WASM
          // must not prevent the CDN runtime from being tried.
          const landmarker = await $game.loadPoseModel(api, fs);
          if (cancelled()) {
            landmarker.close();
            return;
          }
          $game.CAM.landmarker = landmarker;
          $game.CAM.runtimeSource = base;
          $game.CAM.vision = api;
          break;
        } catch (e) {
          cdnError = e;
          api = null;
          fs = null;
        }
      }
      if (!api || !fs)
        throw new Error(
          'MediaPipe 主/备用 CDN 均无法加载：' + ((cdnError && cdnError.message) || '网络不可用'),
        );
      $game.CAM.asp = ($game.CAM.video.videoWidth || 640) / ($game.CAM.video.videoHeight || 480);
      const track = $game.CAM.stream && $game.CAM.stream.getVideoTracks()[0];
      if (track) {
        track.addEventListener(
          'ended',
          () => {
            if ($game.CAM.status === 'ready')
              $game.setCameraFailure(
                new Error('摄像头视频轨道已结束，请检查设备连接或浏览器权限。'),
              );
          },
          { once: true },
        );
      }
      $game.CAM.ready = true;
      $game.CAM.status = 'ready';
      $game.CAM.base = null;
      $game.setInputMode('REAL_CAMERA');
      $game.toast('摄像头已连接，请在小窗中确认站位并完成校准', 3500);
      // 摄像头确认就绪后自动进入下一步，无需再按 Enter（停留在入口时才自动跳转）
      if ($game.G.flow === 'ENTRY' && $game.G.wantCam)
        setTimeout(() => {
          if ($game.G.flow === 'ENTRY' && $game.CAM.status === 'ready') $game.startFromEntry();
        }, 800);
    } catch (e) {
      if (cancelled()) return;
      $game.setCameraFailure(e);
    }
    if ($game.G.flow === 'INTRO' || $game.G.flow === 'CALIB' || $game.G.flow === 'ENTRY')
      $game.renderScreen();
  };

  $game.switchToKeyboard = function switchToKeyboard() {
    $game.G.wantCam = false;
    $game.CAM.generation = ($game.CAM.generation || 0) + 1;
    if ($game.CAM.landmarker) {
      try {
        $game.CAM.landmarker.close();
      } catch {}
      $game.CAM.landmarker = null;
    }
    $game.stopCameraStream();
    $game.CAM.status = 'idle';
    $game.setInputMode('SIMULATED_INPUT');
    $game.updatePreviewStatus();
  };

  $game.angle = function angle(a, b, c) {
    const v1x = a.x - b.x,
      v1y = a.y - b.y,
      v2x = c.x - b.x,
      v2y = c.y - b.y;
    const cs = (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) + 1e-6);
    return (Math.acos($game.clamp(cs, -1, 1)) * 180) / Math.PI;
  };

  $game.processCamera = function processCamera() {
    if (!$game.CAM.ready || $game.CAM.video.readyState < 2) return;
    const v = $game.CAM.video,
      now = performance.now();
    if (v.currentTime === $game.CAM.lastVT) {
      if (now - $game.CAM.lastFrameAt > 1000) {
        $game.CAM.bad = 99;
        $game.CAM.F.valid = false;
        $game.CAM.tracking = 'TRACKING_LOST';
      }
      return;
    }
    const dt = $game.CAM.lastFrameAt
      ? Math.max(1 / 120, Math.min(0.12, (now - $game.CAM.lastFrameAt) / 1000))
      : 1 / 30;
    $game.CAM.lastVT = v.currentTime;
    $game.CAM.lastFrameAt = now;
    let res;
    try {
      res = $game.CAM.landmarker.detectForVideo(v, now);
    } catch (e) {
      $game.CAM.bad++;
      $game.CAM.F.valid = false;
      return;
    }
    $game.CAM.infer++;
    const lm = res && res.landmarks && res.landmarks[0];
    if (!lm) {
      $game.CAM.bad++;
      $game.CAM.F.valid = false;
      $game.CAM.tracking = 'TRACKING_LOST';
      for (const i of $game.KP) {
        const q = $game.CAM.sm[i];
        if (q) {
          q.state = now - q.seenAt <= 220 ? 'UNSTABLE' : 'LOST';
        }
      }
      return;
    }
    const smoothPoint = (i, p) => {
      const conf = Math.min(
        p.visibility == null ? 1 : p.visibility,
        p.presence == null ? 1 : p.presence,
      );
      let q = $game.CAM.sm[i];
      if (conf < 0.5) {
        if (!q) {
          $game.CAM.sm[i] = {
            x: p.x,
            y: p.y,
            v: conf,
            state: conf < 0.3 ? 'LOST' : 'UNSTABLE',
            seenAt: now,
          };
          return;
        }
        q.v = conf;
        q.state = conf < 0.3 ? 'LOST' : 'UNSTABLE';
        if (now - q.seenAt > 220) q.state = 'LOST';
        return;
      }
      if (!q || q.state === 'LOST' || now - q.seenAt > 220) {
        $game.CAM.sm[i] = { x: p.x, y: p.y, v: conf, state: 'STABLE', seenAt: now };
        return;
      }
      const dx = (p.x - q.x) * (v.videoWidth || 640),
        dy = (p.y - q.y) * (v.videoHeight || 480),
        speed = Math.hypot(dx, dy) / dt;
      if (Math.hypot(dx, dy) < $game.CAM.jitterPx) {
        q.v = conf;
        q.state = 'STABLE';
        q.seenAt = now;
        return;
      }
      const alpha = $game.clamp(0.22 + speed / 900, 0.22, 0.78);
      $game.CAM.smoothAlpha = $game.CAM.smoothAlpha * 0.8 + alpha * 0.2;
      q.x += (p.x - q.x) * alpha;
      q.y += (p.y - q.y) * alpha;
      q.v = conf;
      q.state = 'STABLE';
      q.seenAt = now;
    };
    $game.CAM.rawPoints = lm.map((p) => {
      const conf = Math.min(
        p.visibility == null ? 1 : p.visibility,
        p.presence == null ? 1 : p.presence,
      );
      return {
        x: p.x,
        y: p.y,
        v: conf,
        state: conf >= 0.5 ? 'STABLE' : conf < 0.3 ? 'LOST' : 'UNSTABLE',
      };
    });
    for (let i = 0; i < 33; i++)
      smoothPoint(i, lm[i] || { x: 0, y: 0, visibility: 0, presence: 0 });
    const s = $game.CAM.sm,
      ok = (i) => s[i] && s[i].state === 'STABLE',
      required = [11, 12, 15, 16, 23, 24, 25, 26, 27, 28],
      allStable = required.every(ok);
    $game.CAM.bad = allStable ? 0 : $game.CAM.bad + 1;
    const count = $game.KP.filter(ok).length;
    $game.CAM.tracking = allStable
      ? 'TRACKING_OK'
      : count >= 6
        ? 'TRACKING_UNSTABLE'
        : 'TRACKING_LOST';
    if (!allStable) {
      $game.CAM.F.valid = false;
      return;
    }
    // 判定坐标保持 MediaPipe 原始方向；只有显示层做镜像。
    const shM = { x: (s[11].x + s[12].x) / 2, y: (s[11].y + s[12].y) / 2 },
      hipM = { x: (s[23].x + s[24].x) / 2, y: (s[23].y + s[24].y) / 2 };
    const S = Math.max(0.04, Math.hypot(s[11].x - s[12].x, s[11].y - s[12].y));
    $game.CAM.raw = {
      shY: shM.y,
      hipY: hipM.y,
      shX: shM.x,
      hipX: hipM.x,
      T: Math.max(0.05, Math.abs(hipM.y - shM.y)),
      S,
      hipOk: true,
      wristLY: s[15].y,
      wristRY: s[16].y,
      wristsOk: true,
    };
    const B = $game.CAM.base;
    if (!B) {
      $game.CAM.F.valid = false;
      return;
    }
    let swL = 0,
      swR = 0;
    for (const [w, sh] of [
      [15, 11],
      [16, 12],
    ]) {
      const dx = (s[w].x - s[sh].x) / S;
      if (dx > 0.1) swL = Math.max(swL, dx);
      if (dx < -0.1) swR = Math.max(swR, -dx);
    }
    const rr = [
        [15, 11],
        [16, 12],
      ].map(([w, sh]) => (s[sh].y - s[w].y) / B.T),
      rMin = Math.min(...rr);
    const raise = $game.G.lowImpact ? Math.max(rMin, Math.max(...rr) - 0.1) : rMin;
    if (rMin > 0.03) {
      swL = 0;
      swR = 0;
    }
    let sq = Math.max(((shM.y - B.shY) / B.T) * 0.8, (hipM.y - B.hipY) / B.T);
    const knees = [
      [23, 25, 27],
      [24, 26, 28],
    ].map(([h, k, a]) => $game.angle(s[h], s[k], s[a]));
    $game.CAM.knee = (knees[0] + knees[1]) / 2;
    sq = Math.max(sq, (165 - $game.CAM.knee) / 110);
    $game.CAM.F = {
      valid: $game.CAM.tracking === 'TRACKING_OK',
      squat: sq,
      swingL: swL,
      swingR: swR,
      raise,
    };
  };

  $game.features = function features() {
    return $game.G.inputMode === 'REAL_CAMERA' ? $game.CAM.F : $game.SIM.f;
  };

  $game.updateMachines = function updateMachines() {
    const f = $game.features(),
      t = $game.clockNow();
    $game.G.highSens = false;
    $game.M.RAISE.update(f.raise, t, f.valid);
    $game.M.SQUAT.update(f.squat, t, f.valid);
    $game.M.SWING_L.update(f.swingL, t, f.valid);
    $game.M.SWING_R.update(f.swingR, t, f.valid);
  };

  $game.setInputMode = function setInputMode(m) {
    if ($game.G.inputMode === m) return;
    $game.G.inputMode = m;
    $game.resetMachines();
    $game.simClear();
    if ($game.G.flow === 'PERFORMANCE') $game.G.perfModes.add(m);
    if ($game.G.flow === 'TUTORIAL') {
      if ($game.G.teachRec) $game.G.teachRec.modes.add(m);
      if ($game.G.tut) $game.G.tut.doneAt = null;
    }
    const b = $game.$('tbInput');
    b.textContent = m;
    b.className = 'chip ' + (m === 'REAL_CAMERA' ? 'badge-cam' : 'badge-sim');
    if (m === 'SIMULATED_INPUT' && $game.G.lost) $game.exitLost();
    $game.updatePreviewStatus();
  };
}

export function initialize() {
  $game.CAM = {
    status: 'idle',
    error: '',
    video: $game.$('previewVideo'),
    stream: null,
    landmarker: null,
    ready: false,
    lastVT: -1,
    lastFrameAt: 0,
    sm: {},
    pose: null,
    rawPoints: null,
    asp: 4 / 3,
    bad: 0,
    raw: null,
    base: null,
    F: { valid: false, squat: 0, swingL: 0, swingR: 0, raise: -1 },
    infer: 0,
    ifps: 0,
    knee: null,
    smoothAlpha: 0.25,
    jitterPx: 1.8,
    tracking: 'TRACKING_LOST',
    motion: {
      lastT: 0,
      prevL: null,
      prevR: null,
      prevVL: 0,
      prevVR: 0,
      prevAL: 0,
      prevAR: 0,
      body: 0,
    },
  };

  $game.POSE_CONNECTIONS = [
    [11, 12],
    [11, 13],
    [13, 15],
    [12, 14],
    [14, 16],
    [11, 23],
    [12, 24],
    [23, 24],
    [23, 25],
    [25, 27],
    [24, 26],
    [26, 28],
  ];

  $game.previewEls = {
    canvas: $game.$('posePreviewCanvas'),
    placeholder: $game.$('previewPlaceholder'),
    status: $game.$('previewStatus'),
    tracking: $game.$('trackingStatus'),
    smooth: $game.$('smoothStatus'),
    raw: $game.$('rawDebugToggle'),
    overlay: $game.$('poseOverlayToggle'),
  };

  $game.previewCtx = $game.previewEls.canvas.getContext('2d');

  for (const event of ['loadeddata', 'playing', 'emptied'])
    $game.CAM.video.addEventListener(event, $game.updatePreviewStatus);

  $game.previewEls.overlay.addEventListener('change', $game.drawPosePreview);

  $game.previewEls.raw.addEventListener('change', $game.drawPosePreview);
}
