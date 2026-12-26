/** 玩家页面、反馈与隐藏诊断。通过 shared runtime 显式共享状态；register 不执行游戏流程。 */
import { runtime as $game } from './runtime.js';

export function register() {
  $game.kt = function kt(k) {
    const T = {
      squat: ['按住 S 半蹲', '屈膝半蹲并保持'],
      rise: ['松开 S 起身', '起身站直'],
      swingL: ['按 A 左挥', '向你的左侧挥臂'],
      swingR: ['按 D 右挥', '向你的右侧挥臂'],
      fork: ['A 左 / D 右', '向左或向右挥臂'],
      raise: ['按住 W 上举', '双臂举过肩并保持'],
      release: ['按 空格 释放', '放下双臂'],
    };
    return T[k][$game.G.inputMode === 'REAL_CAMERA' ? 1 : 0];
  };

  $game.modeTag = function modeTag() {
    return $game.G.inputMode === 'REAL_CAMERA'
      ? '<span class="tag cam">摄像头体感</span>'
      : '<span class="tag sim">键盘游玩</span>';
  };

  $game.camStatusText = function camStatusText() {
    if (!$game.G.wantCam) return '键盘游玩';
    return {
      idle: '等待连接',
      loading: '正在准备摄像头和动作识别，请稍候…',
      ready: '摄像头已连接，请在小窗中确认站位',
      failed: '暂未连接：' + $game.CAM.error + ' 可先用键盘游玩',
    }[$game.CAM.status];
  };

  $game.renderScreen = function renderScreen() {
    const sc = $game.$('screen');
    sc.className = '';
    let h = '';
    const f = $game.G.flow;
    if (f === 'TITLE') {
      $game.setFlow('ENTRY');
      return;
    } else if (f === 'ENTRY') {
      h = `<div class="card"><h1>体感狮阵</h1><p class="note">跟随鼓乐，带领青狮穿阵采青。摄像头画面仅在本机处理。</p><div class="sub">海岛小镇 · 节庆夜 · 青狮穿阵采青</div>
      <p>今夜小镇节庆，鼓师邀请你与武术队共演一场青狮穿阵。跟着鼓点伏身起势、左右引阵、举狮蓄势，选择穿阵路线，完成合阵与采青。</p>
      <p class="note">正式表演约 ${$game.SONG_LEN} 秒；鼓点与灯火从舒缓起势逐段加密，最终在合阵采青处收束。</p>
      <div class="opt"><label><input type="checkbox" id="optLow" ${$game.G.lowImpact ? 'checked' : ''}> 低冲击模式：动作幅度更小、保持更短、判定窗口更宽；阵法选择、节奏互动、采青全部保留</label></div>
      <div class="opt">输入方式：
        <label><input type="radio" name="inm" value="SIM" ${$game.G.wantCam ? '' : 'checked'}> 键盘游玩：S 伏身，A / D 挥臂，W 上举，空格释放</label>
        <label><input type="radio" name="inm" value="CAM" ${$game.G.wantCam ? 'checked' : ''}> 摄像头体感：按取景小窗调整站位；首次连接可能需要下载识别组件</label>
      </div>
      <div class="opt debug-only"><b>音画同步校准</b>
        <label>Audio Offset <input id="optAudioOffset" type="range" min="-180" max="180" step="5" value="${Math.round($game.G.audioOffset * 1000)}" oninput="this.nextElementSibling.textContent=this.value+'ms'"><span>${Math.round($game.G.audioOffset * 1000)}ms</span></label>
        <label>Video Offset <input id="optVideoOffset" type="range" min="-180" max="180" step="5" value="${Math.round($game.G.videoOffset * 1000)}" oninput="this.nextElementSibling.textContent=this.value+'ms'"><span>${Math.round($game.G.videoOffset * 1000)}ms</span></label>
        <p class="note">判定圈收缩到中心时对齐重拍；摄像头延迟由系统自动估计补偿。</p>
      </div>
      <div class="center"><button class="big" id="btnStart">进入游戏 (Enter)</button></div>
      <p class="note">游戏化设计声明：本作的阵位路线、岔路、挂青台、判定窗口与合阵/采青条件为原创游戏规则，不是泉州刣狮的真实历史套路或阵法步法。原创美术、原创背景音乐及实时合成音效。</p></div>`;
    } else if (f === 'INTRO') {
      sc.className = 'left';
      h = `<div class="card" style="max-width:520px"><h2>青狮 · 本局目标</h2>
      <p>听鼓、看动作图，带领青狮穿过阵门。两次岔路由你挥臂选择；最后保持上举，听到锣声后释放采青。无需跳跃，动作以舒适为度。</p>
      <ul><li>起势鼓：伏身蓄力后起身起势</li><li>行阵鼓：按提示左右引阵，阵线收拢</li>
      <li><b>岔路一</b>：左挥进 <span style="color:#ff7a6a">长蛇道（红·窄阵·鼓密）</span>，右挥进 <span style="color:#7ab0ff">蝶翼道（蓝·宽阵·鼓缓）</span></li>
      <li><b>岔路二</b>：选择左台或右台挂青</li><li>蓄势鼓：双臂上举保持，锣响后释放 → 高姿采青 / 低姿穿出</li></ul>
      <table class="keys"><tr><td>伏身·起势</td><td><kbd>S</kbd> 按住直到进度条满，松开起身</td><td>摄像头：屈膝半蹲</td></tr>
      <tr><td>左挥 / 右挥</td><td><kbd>A</kbd> / <kbd>D</kbd></td><td>摄像头：手臂向你的左/右侧挥出</td></tr>
      <tr><td>上举·释放</td><td><kbd>W</kbd> 按住直到进度条满，<kbd>空格</kbd> 释放</td><td>摄像头：双臂过肩保持，放下即释放</td></tr>
      <tr><td>其他</td><td colspan="2"><kbd>P</kbd>/<kbd>Esc</kbd> 暂停　<kbd>K</kbd> 切回键盘</td></tr></table>
      <p>当前输入：${$game.modeTag()}　低冲击：${$game.G.lowImpact ? '开' : '关'}</p>
      <p class="note" id="camStatus">输入状态：${$game.camStatusText()}</p>
      ${$game.G.wantCam && $game.CAM.status === 'failed' ? '<div class="center"><button class="ghost" id="btnCamRetry">重试摄像头</button>　<button class="ghost" id="btnCamKeyboard">改用键盘游玩</button></div>' : ''}
      <div class="center"><button class="big" id="btnNext">下一步：校准 (Enter)</button></div></div>`;
    } else if (f === 'CALIB') {
      sc.className = 'top';
      const sim = !($game.G.wantCam && $game.CAM.status !== 'failed');
      h = sim
        ? `<div class="card center" style="max-width:560px"><h2>键盘准备</h2>
        <p>记住动作键位，准备跟青狮热身。</p>
        <p style="font-size:44px;color:#ffd77a" id="calibCount">3.0</p>
        <p class="note">键盘模式无需摄像头校准。${$game.CAM.status === 'failed' ? '<br>摄像头失败原因：' + $game.CAM.error : ''}</p></div>`
        : `<div class="card center" style="max-width:640px"><h2>摄像头校准 · 站立基线</h2>
        <p id="calibStatus">准备中…</p><p style="font-size:30px;color:#ffd77a">稳定倒计时 <span id="calibCount">—</span></p>
        <p class="note">请站在虚线框内，露出肩、手腕、髋部（最好全身），自然站立 3 秒。系统采集肩宽、躯干长和髋高作为个人基线。</p>
        <div id="calibTimeout" style="display:none;margin-top:8px"><p>长时间未完成校准。</p>
        <button id="btnCalRetry">重试</button> <button class="ghost" id="btnCalKb">改用键盘游玩</button></div>
        <div style="margin-top:8px"><button class="ghost" id="btnCalKb2">改用键盘游玩</button></div></div>`;
    } else if (f === 'TUTORIAL') {
      sc.className = 'left';
      const T = $game.G.tut,
        cam = $game.G.inputMode === 'REAL_CAMERA';
      const dbg = $game.G.debug
        ? '<button class="ghost" id="btnTeachSkip">跳过教学（仅调试）</button>'
        : '';
      if (T.state === 'TEACH_INTRO') {
        h = `<div class="card" style="max-width:600px"><h2>动作教学 ${$game.modeTag()}</h2>
        <p>先跟着青狮练习三个动作：伏身起势、左右挥臂、上举释放。等进度圈亮满后再收回动作，教学不计分。</p>
        <table class="keys">
        <tr><td>伏身·起势</td><td><kbd>S</kbd> 按住半蹲，保持到进度条满后松开起身</td></tr>
        <tr><td>左挥 · 右挥</td><td><kbd>A</kbd> 左挥，<kbd>D</kbd> 右挥（先左后右，各一次）</td></tr>
        <tr><td>上举 · 释放</td><td><kbd>W</kbd> 按住上举并保持到进度条满，<kbd>空格</kbd> 释放</td></tr>
        </table>
        <p class="note">摄像头模式：屈膝半蹲 / 手臂向你的左右侧挥出 / 双臂过肩保持后放下。低冲击模式下幅度更小、保持更短。</p>
        <p class="note">输入状态：${$game.camStatusText()}</p>
        <div class="center"><button class="big" id="btnTeachStart">开始教学 (Enter)</button></div>
        <div class="center" style="margin-top:8px">${dbg}</div></div>`;
      } else if (T.state === 'TEACH_DONE') {
        h = `<div class="card center" style="max-width:600px"><h2>教学完成</h2>${$game.teachStepsHtml(T)}
        <p>教学完成，进入表演</p><p class="note">约 2.5 秒后自动开始表演</p>
        <div class="center"><button class="big" id="btnTeachEnter">进入表演 (Enter)</button>　<button class="ghost" id="btnTeachAgain">再练一次</button></div></div>`;
      } else {
        const idx = $game.TEACH_ORDER.indexOf(T.state),
          cur = $game.TEACH[T.state];
        const title = T.state === 'TEACH_WAVE' ? (T.wave === 'L' ? '左挥' : '右挥') : cur.name;
        let text = cam ? cur.cam : cur.kb;
        if (T.state === 'TEACH_WAVE')
          text =
            T.wave === 'L'
              ? cam
                ? '手臂向<b>你的左侧</b>水平挥出'
                : '按 <kbd>A</kbd> 左挥'
              : cam
                ? '手臂向<b>你的右侧</b>水平挥出'
                : '按 <kbd>D</kbd> 右挥';
        const poseFile =
          T.state === 'TEACH_CROUCH'
            ? 'crouch'
            : T.state === 'TEACH_WAVE'
              ? T.wave === 'L'
                ? 'left'
                : 'right'
              : 'rise';
        const diag = `<figure class="teach-art"><img src="assets/lion-pose-${poseFile}.webp" alt="青狮${title}动作示范"><figcaption>${title}</figcaption></figure>`;
        const ring =
          '<svg width="92" height="92" viewBox="0 0 96 96" aria-label="保持进度"><circle cx="48" cy="48" r="40" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="8"/><circle id="teachRing" cx="48" cy="48" r="40" fill="none" stroke="#4dffa0" stroke-width="8" stroke-linecap="round" transform="rotate(-90 48 48)" stroke-dasharray="251.33" stroke-dashoffset="251.33"/></svg>';
        const beat =
          T.state === 'TEACH_WAVE'
            ? '<div style="position:relative;height:72px;margin:4px 0 2px"><div class="teachTarget"></div><div class="teachBeat" id="teachBeat"></div></div><p class="note">提示圈收缩到中心时挥臂。节拍偏差仅供参考，不影响通过。</p>'
            : '';
        h = `<div class="card" style="max-width:600px"><h2>动作教学 ${idx + 1}/3：${title} ${$game.modeTag()}</h2>
        ${$game.teachStepsHtml(T)}
        <div style="display:flex;gap:14px;align-items:center">
          <div style="flex:0 0 110px">${diag}</div>
          <div style="flex:1"><p>${text}</p>${$game.G.lowImpact ? '<p class="note">' + cur.low + '</p>' : ''}</div>
          <div style="flex:0 0 92px">${ring}</div>
        </div>
        ${beat}
        <p><b id="tutState"></b></p>
        <p id="tutRes" class="note" style="font-size:15px;color:#ffe8a8">${T.msg || ''}</p>
        <div class="center" style="margin-top:6px"><button class="ghost" id="btnTeachDemo">重新演示</button> <button class="ghost" id="btnTeachRetry">重试本步</button> ${dbg}</div>
        <p class="note">键位：S 半蹲 · A 左挥 · D 右挥 · W 上举 · 空格释放。${cam ? '请以自己的左右方向挥臂' : '按提示完成动作'}</p></div>`;
      }
    } else if (f === 'RESULT') {
      const P = $game.G.P,
        modes = [...$game.G.perfModes];
      const routeNm = !P.events.some((e) => e.type === 'fork1')
        ? '本关无路线分岔'
        : P.route === 'L'
          ? '左 · 长蛇道（红灯笼 · 窄阵 · 鼓密）'
          : '右 · 蝶翼道（蓝灯笼 · 宽阵 · 鼓缓）';
      const sideNm = !P.events.some((e) => e.type === 'fork2')
        ? '本关无挂青台选择'
        : P.side === 'L'
          ? '左台挂青'
          : '右台挂青';
      const endNm =
        P.ending === 'HIGH'
          ? '高姿采青'
          : P.ending === 'LOW_FULL'
            ? '低姿穿出（低冲击完整版）'
            : '突围后低姿穿出';
      const formNm =
        P.ending === 'HIGH'
          ? P.route === 'L'
            ? '蛇身盘绕 → 合围完整'
            : '双翼合拢 → 合围完整'
          : P.ending === 'LOW_FULL'
            ? '队伍分流让道 → 合阵完成'
            : '合阵未成 → 青狮突围';
      const total = P.stats.perfect + P.stats.good + P.stats.miss;
      const modeTxt =
        modes.length > 1 ? '混合输入' : modes[0] === 'REAL_CAMERA' ? '摄像头体感' : '键盘游玩';
      h = `<div class="card" style="max-width:640px"><h2>结算 · 评级 <span style="font-size:40px;color:#fff2a8">${P.grade}</span>　得分 ${P.score}</h2>
      <table class="keys">
      <tr><td>穿阵路线</td><td>${routeNm}${P.forcedRoute ? '（超时随阵）' : ''}</td></tr>
      <tr><td>挂青台</td><td>${sideNm}${P.forcedSide ? '（超时随阵）' : ''}</td></tr>
    <tr><td>动作成功率</td><td>${Math.round(P.rate * 100)}%（${P.stats.perfect + P.stats.good}/${total}）　精准 ${P.stats.perfect} · 命中 ${P.stats.good} · 错过 ${P.stats.miss} · 最大连击 ${P.maxCombo} · 余力 ${Math.round(P.health)}%</td></tr>
      <tr><td>上举保持</td><td>${Math.round(P.holdRatio * 100)}%（达标线 ${$game.G.lowImpact ? 60 : 80}%）　释放判定：${{ PERFECT: '精准', GOOD: '命中', MISS: '错过' }[P.releaseRes] || '—'}</td></tr>
      <tr><td>合阵结果</td><td>${formNm}</td></tr>
      <tr><td>正式表演时长</td><td>约 ${$game.SONG_LEN} 秒（目标范围 90–150 秒）</td></tr>
      <tr><td>结尾类型</td><td><b>${endNm}</b>　<span class="note">${P.endReason}</span></td></tr>
      <tr><td>低冲击模式</td><td>${$game.G.lowImpact ? '是' : '否'}</td></tr>
      <tr><td>输入模式</td><td>${modeTxt}</td></tr>
      <tr><td>校准</td><td>${$game.G.inputMode === 'REAL_CAMERA' ? '已采集自然站姿基线' : '键盘无需校准'}</td></tr>
      <tr><td>动作教学</td><td>${$game.teachStatusText()}</td></tr>
      <tr><td>阵谱</td><td>起势 → 行阵（收拢 ${P.level}/4 档） → ${P.route === 'L' ? '长蛇道' : '蝶翼道'} → ${sideNm} → ${endNm}</td></tr>
      </table>
      <div class="center"><button class="big" id="btnReplay">再来一局 (Enter)</button>
      <div style="margin-top:8px"><button class="ghost debug-only" id="btnExport">导出本局测试记录(JSON)</button> <button class="ghost" id="btnEntry">返回入口</button></div></div>
      <p class="note">阵位、路线、判定与结局规则均为游戏化设计，不是泉州刣狮的真实历史套路。试试另一条路线或另一种结尾。</p></div>`;
    }
    sc.innerHTML = h;
    const on = (id, fn) => {
      const e = $game.$(id);
      if (e) e.onclick = fn;
    };
    document.querySelectorAll('input[name=inm]').forEach(
      (r) =>
        (r.onchange = () => {
          if (r.value === 'CAM') {
            $game.G.wantCam = true;
            $game.updatePreviewStatus();
            // Start on the radio click so permission and model loading begin while
            // the player is still reading the intro screen.
            if ($game.CAM.status !== 'ready' && $game.CAM.status !== 'loading') $game.initCamera();
          } else {
            $game.switchToKeyboard();
          }
        }),
    );
    on('btnStart', $game.startFromEntry);
    on('btnTitleStart', () => $game.setFlow('ENTRY'));
    on('btnTitleClose', () => $game.setFlow('ENTRY'));
    on('btnNext', () => $game.setFlow('CALIB'));
    on('btnGo', $game.startPerformance);
    on('btnReplay', $game.startPerformance);
    on('btnEntry', () => $game.setFlow('ENTRY'));
    on('btnExport', $game.exportLog);
    on('btnCamRetry', () => $game.initCamera());
    on('btnCamKeyboard', () => {
      $game.switchToKeyboard();
      $game.renderScreen();
      $game.toast('已切换为键盘，可以开始游玩', 3000);
    });
    on('btnCalRetry', () => {
      $game.G.calib = { t: 0, total: 0, stable: 0, samples: [] };
      $game.$('calibTimeout').style.display = 'none';
    });
    const kb = () => {
      $game.switchToKeyboard();
      $game.renderScreen();
    };
    on('btnCalKb', kb);
    on('btnCalKb2', kb);
    on('btnTeachStart', $game.startTeachSteps);
    on('btnTeachSkip', $game.skipTeach);
    on('btnTeachDemo', $game.teachDemo);
    on('btnTeachRetry', $game.retryTeachStep);
    on('btnTeachEnter', () => $game.startPerformance());
    on('btnTeachAgain', () => {
      $game.initTeach();
      $game.renderScreen();
    });
  };

  $game.handleEnter = function handleEnter() {
    const f = $game.G.flow;
    if (f === 'TITLE') $game.setFlow('ENTRY');
    else if (f === 'ENTRY') $game.startFromEntry();
    else if (f === 'INTRO') $game.setFlow('CALIB');
    else if (f === 'TUTORIAL') {
      if ($game.G.tut.state === 'TEACH_INTRO') $game.startTeachSteps();
      else if ($game.G.tut.state === 'TEACH_DONE') $game.startPerformance();
    } else if (f === 'RESULT') $game.startPerformance();
  };

  $game.nextPromptEvent = function nextPromptEvent(st) {
    let best = null;
    for (const ev of $game.activeEvents()) {
      if (ev.done) continue;
      const pt = ev.prompt != null ? ev.prompt : ev.t - 2.4;
      if (st < pt) continue;
      if (!best || ev.t < best.t) best = ev;
    }
    return best;
  };

  $game.updatePrompt = function updatePrompt() {
    const box = $game.$('prompt');
    if ($game.G.flow !== 'PERFORMANCE') {
      box.style.display = 'none';
      return;
    }
    const P = $game.G.P,
      st = $game.songT(),
      ev = $game.nextPromptEvent(st);
    const bar = $game.$('pBar');
    bar.style.display = 'none';
    if (!ev) {
      if (P.releaseDone && st < 96) {
        box.style.display = 'block';
        box.className = '';
        $game.$('pIcon').textContent = '…';
        $game.$('pText').textContent = '合阵未成，等待收束';
        $game.$('pSub').textContent = '';
        return;
      }
      box.style.display = 'none';
      return;
    }
    box.style.display = 'block';
    const inWin = st >= ev.t - $game.evPre(ev) && st <= ev.t + $game.evPost(ev);
    const dif = $game.difficultyAt(st);
    box.className = (inWin ? 'active ' : '') + (dif.pressure > 0.62 ? 'pressure' : '');
    let icon = '',
      text = ev.label,
      sub = '';
    const beats = $game.beatsUntil(st, ev.t);
    const denseSwing = ev.type === 'swing' && ev.t >= 86 && ev.t < 96;
    const revealSwing = true; // 所有方向在预告轨提前可见
    switch (ev.type) {
      case 'squat':
        icon = '↓';
        sub = $game.kt('squat');
        break;
      case 'rise':
        icon = '↑';
        sub = $game.kt('rise');
        break;
      case 'swing':
        if (denseSwing && !revealSwing) {
          icon = '○';
          text = '准备卡拍';
          sub = '收缩圈对准鼓点，先不要出手';
        } else {
          icon = ev.dir === 'L' ? '⟵' : '⟶';
          sub = $game.kt(ev.dir === 'L' ? 'swingL' : 'swingR');
        }
        break;
      case 'fork1':
        icon = '⟵ ⟶';
        text = '岔路一：左·长蛇道 / 右·蝶翼道';
        sub = $game.kt('fork');
        break;
      case 'fork2':
        icon = '⟵ ⟶';
        text = '岔路二：左台 / 右台挂青';
        sub = $game.kt('fork');
        break;
      case 'raise':
        icon = '▲ ▲';
        sub = $game.kt('raise');
        break;
      case 'release':
        icon = '▲ ▲';
        bar.style.display = 'block';
        $game.$('pBarI').style.width = P.holdRatio * 100 + '%';
        text =
          st < 94.8
            ? '保持上举…锣响后释放'
            : inWin
              ? '锣响！立刻放下双臂，采青！'
              : '准备释放！';
        sub =
          '保持 ' +
          Math.round(P.holdRatio * 100) +
          '%（需 ≥ ' +
          ($game.G.lowImpact ? 60 : 80) +
          '%）· ' +
          $game.kt('release');
        break;
      case 'decoy':
        if (ev.t >= 86 && st < ev.t - 0.45) {
          icon = '⚠';
          text = '注意干扰';
          sub = '保持节拍，不要抢拍';
        } else {
          icon = '⚠';
          text = ev.label;
          sub = '不要做这个动作 · 误触会扣体力';
        }
        break;
    }
    $game.$('pIcon').textContent = icon;
    $game.$('pText').textContent = text;
    $game.$('pSub').textContent =
      (ev.type === 'release'
        ? ''
        : inWin
          ? '判定窗口中！ '
          : beats > 0
            ? beats.toFixed(1) + ' 拍后 · '
            : '') + sub;
  };

  $game.showJudge = function showJudge(kind, sub) {
    const d = document.createElement('div');
    d.className = 'jd ' + kind;
    d.innerHTML =
      (kind === 'INFO' ? '' : { PERFECT: '精准', GOOD: '命中', MISS: '错过' }[kind] || kind) +
      '<small>' +
      sub +
      '</small>';
    $game.$('judge').appendChild(d);
    setTimeout(() => d.remove(), 950);
  };

  $game.showBanner = function showBanner(a, b) {
    const bn = $game.$('banner');
    if ($game.G.flow === 'RESULT') {
      bn.classList.remove('show');
      $game.$('bn1').textContent = '';
      $game.$('bn2').textContent = '';
      return;
    }
    $game.$('bn1').textContent = a;
    $game.$('bn2').textContent = b || '';
    bn.classList.remove('show');
    void bn.offsetWidth;
    bn.classList.add('show');
  };

  $game.toast = function toast(msg, ms) {
    const t = $game.$('toast');
    t.textContent = msg;
    t.style.display = 'block';
    clearTimeout($game.toastTimer);
    $game.toastTimer = setTimeout(() => (t.style.display = 'none'), ms || 2500);
  };

  $game.showOverlay = function showOverlay(html) {
    const o = $game.$('overlay');
    o.innerHTML = '<div class="card center" style="max-width:520px">' + html + '</div>';
    o.classList.add('show');
  };

  $game.hideOverlay = function hideOverlay() {
    $game.$('overlay').classList.remove('show');
    $game.$('overlay').innerHTML = '';
  };

  $game.updateTopbar = function updateTopbar() {
    const f = $game.G.flow;
    let stage = $game.FLOW_NAME[f],
      drum = '—';
    const stNow = $game.G.P ? $game.songT() : 0,
      difNow = $game.difficultyAt(stNow);
    const hpNow = $game.G.P ? Math.round($game.G.P.health) : 100;
    const pc = $game.$('tbPressure');
    if (pc) {
      pc.textContent = '体力：' + hpNow + ' · BPM：' + Math.round(difNow.bpm) + ' · ' + difNow.name;
      pc.className = 'chip pressureChip' + (difNow.pressure > 0.72 ? ' hot' : '');
    }
    document.documentElement.style.setProperty('--pressure', difNow.pressure.toFixed(3));
    if (f === 'TUTORIAL' && $game.G.tut) {
      const names = {
        TEACH_INTRO: '准备',
        TEACH_CROUCH: '1/3 伏身',
        TEACH_WAVE: '2/3 挥臂',
        TEACH_RAISE: '3/3 上举',
        TEACH_DONE: '完成',
      };
      stage = '动作教学 · ' + names[$game.G.tut.state];
      drum = '教学无鼓点';
    }
    if (f === 'PERFORMANCE' && $game.G.P) {
      const st = $game.songT(),
        seg = $game.segAt(Math.max(0, st));
      stage = '表演 · ' + seg.name;
      drum = st < 0 ? '准备' : seg.drum;
      const ev = $game.nextPromptEvent(st);
      if (ev) drum += ' → ' + ev.label;
      $game.$('tbScore').innerHTML =
        '连击 <b>' +
        $game.G.P.combo +
        '</b> · 体力 <b>' +
        Math.round($game.G.P.health) +
        '</b> · 路线 <b>' +
        ($game.G.P.route === 'L' ? '长蛇道' : $game.G.P.route === 'R' ? '蝶翼道' : '未选') +
        '</b> · ' +
        Math.max(0, st).toFixed(1) +
        's';
    }
    if ($game.G.paused) stage += '（暂停）';
    if ($game.G.lost) stage += '（追踪丢失·安全暂停）';
    if ($game.G.teachRec && $game.G.teachRec.skipped) stage += '（教学未完成·仅调试）';
    $game.$('tbStage').textContent = stage;
    $game.$('tbDrum').textContent = drum;
    $game.$('tbLow').textContent = '低冲击：' + ($game.G.lowImpact ? '开' : '关');
    const b = $game.$('tbInput');
    b.textContent =
      ($game.G.debug
        ? $game.G.inputMode
        : $game.G.inputMode === 'REAL_CAMERA'
          ? '摄像头体感'
          : '键盘游玩') +
      ($game.G.wantCam && $game.CAM.status === 'loading' ? '（摄像头加载中）' : '');
    const cs = $game.$('camStatus');
    if (cs) cs.textContent = '输入状态：' + $game.camStatusText();
  };

  $game.updateDebug = function updateDebug() {
    if (!$game.$('debug')) return;
    const el = $game.$('debug');
    el.style.display = $game.G.debug ? 'block' : 'none';
    if (!$game.G.debug || $game.G.rt - $game.dbgT < 0.1) return;
    $game.dbgT = $game.G.rt;
    const p = $game.paramSet(),
      P = $game.G.P,
      st = $game.songT();
    let h =
      '<b>调试面板 · debug=1</b><br>输入模式：<b style="color:' +
      ($game.G.inputMode === 'REAL_CAMERA' ? '#4dffa0' : '#ffc94a') +
      '">' +
      $game.G.inputMode +
      '</b><br>';
    h +=
      '延迟补偿：' +
      Math.round($game.latency() * 1000) +
      'ms' +
      ($game.G.inputMode === 'REAL_CAMERA' ? '（估计值，未个体校准）' : '（键盘无链路延迟）') +
      ' · Audio ' +
      Math.round($game.G.audioOffset * 1000) +
      'ms · Video ' +
      Math.round($game.G.videoOffset * 1000) +
      'ms<br>';
    h +=
      'FPS：' +
      $game.G.fps.toFixed(0) +
      ($game.G.inputMode === 'REAL_CAMERA'
        ? ' · 推理：' + $game.CAM.ifps.toFixed(0) + ' · 丢帧：' + $game.CAM.bad
        : '') +
      '<br>';
    h +=
      '追踪：' +
      $game.CAM.tracking +
      ' · 平滑 α=' +
      $game.CAM.smoothAlpha.toFixed(2) +
      ' · 死区=' +
      $game.CAM.jitterPx.toFixed(1) +
      'px · 肩置信度=' +
      ($game.CAM.sm[11] ? $game.CAM.sm[11].v.toFixed(2) : '—') +
      '<br>';
    h +=
      '判定窗口：' +
      ($game.G.P && $game.nextPromptEvent($game.songT())
        ? (() => {
            const e = $game.nextPromptEvent($game.songT());
            return (
              '[' +
              (e.t - $game.evPre(e)).toFixed(2) +
              ', ' +
              (e.t + $game.evPost(e)).toFixed(2) +
              ']s'
            );
          })()
        : '—') +
      ' · 输入：' +
      $game.G.inputMode +
      '<br>';
    h +=
      '流程：' +
      $game.G.flow +
      (P ? ' · 曲时 ' + st.toFixed(2) + 's · ' + $game.segAt(Math.max(0, st)).id : '') +
      '<br>';
    h +=
      '主动作锁：' +
      ($game.G.lock ? $game.G.lock.name : '无') +
      ' · 模式：' +
      ($game.G.lowImpact ? '低冲击' : '标准') +
      ' · 高敏监听：' +
      ($game.G.highSens ? '开启' : '关闭') +
      '<hr style="border-color:#444">';
    for (const m of [$game.M.SQUAT, $game.M.SWING_L, $game.M.SWING_R, $game.M.RAISE]) {
      const pp = m.p();
      h +=
        m.name.padEnd(8, ' ') +
        ' <span class="st S_' +
        m.state +
        '">' +
        m.state +
        '</span> v=' +
        m.v.toFixed(2) +
        '<br><span style="color:#999">进入≥' +
        pp.enter +
        ' 退出≤' +
        pp.exit +
        ' 确认' +
        Math.round(pp.confirm * 1000) +
        'ms 保持' +
        Math.round(pp.hold * 1000) +
        'ms 冷却' +
        Math.round(pp.cooldown * 1000) +
        'ms</span>' +
        '<div class="mb"><i style="width:' +
        (m.prog * 100).toFixed(0) +
        '%"></i></div>';
    }
    if (P) {
      const ev = $game.nextPromptEvent(st);
      if (ev) {
        h +=
          '当前判定：' +
          ev.id +
          ' ' +
          ev.type +
          (ev.dir ? '(' + ev.dir + ')' : '') +
          '<br>窗口 [' +
          (ev.t - $game.evPre(ev)).toFixed(2) +
          ', ' +
          (ev.t + $game.evPost(ev)).toFixed(2) +
          ']s · 距鼓点 ' +
          (st - ev.t).toFixed(2) +
          's<br>';
      }
      h +=
        '动态谱面：' +
        (P.beatmap ? P.beatmap.length : 0) +
        ' 拍 · 节拍能量 ' +
        Math.round($game.G.beatEnergy * 100) +
        '%<br>';
      h +=
        '上举保持比例：' +
        Math.round(P.holdRatio * 100) +
        '% · 结局：' +
        (P.ending || '未定') +
        '<br>';
    }
    h += '最近动作事件：' + $game.actLog.join(' | ');
    el.innerHTML = h;
  };

  $game.exportLog = function exportLog() {
    const P = $game.G.P;
    if (!$game.G.debug || !P) return;
    const data = {
      build: '体感狮阵 v0.1',
      exportedAt: new Date().toISOString(),
      inputModes: [...$game.G.perfModes],
      conclusionScope:
        $game.G.perfModes.has('REAL_CAMERA') && $game.G.perfModes.size === 1
          ? 'REAL_CAMERA：可用于摄像头识别测试'
          : 'SIMULATED_INPUT 或混合：仅验证流程与判定逻辑，不代表摄像头识别准确率',
      lowImpact: $game.G.lowImpact,
      calib: $game.G.calibResult,
      route: P.route,
      side: P.side,
      ending: P.ending,
      endReason: P.endReason,
      holdRatio: +P.holdRatio.toFixed(3),
      stats: P.stats,
      rate: +P.rate.toFixed(3),
      score: P.score,
      grade: P.grade,
      events: P.log,
      latencyCompMs: Math.round($game.latency() * 1000),
      teachCompleted: !!($game.G.teachRec && $game.G.teachRec.completed),
      teachSkipped: !!($game.G.teachRec && $game.G.teachRec.skipped),
      teachInputModes: $game.G.teachRec ? [...$game.G.teachRec.modes] : [],
      teachWrongDir: $game.G.teachRec ? $game.G.teachRec.wrongDir : 0,
      teachNote: $game.G.teachRec && $game.G.teachRec.skipped ? '教学未完成，仅调试' : '',
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    );
    a.download = 'lion_test_' + [...$game.G.perfModes].join('-') + '_' + Date.now() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

export function initialize() {
  $game.toastTimer = null;

  $game.dbgT = 0;
}
