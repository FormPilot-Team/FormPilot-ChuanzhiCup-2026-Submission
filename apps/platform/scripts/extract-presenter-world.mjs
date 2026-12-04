/** Local display-only 3D inference. Never modifies the scoring reference tracks. */
import { chromium } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const args = process.argv.slice(2)
const arg = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback
const videoSrc = arg('--video', '/assets/routines/taijiquan-standard.mp4')
const output = arg('--out', 'public/assets/digital-human/taijiquan-world.json')
const fps = Number(arg('--fps', '10'))
const sampleTimes = arg('--times', '')?.split(',').filter(Boolean).map(Number)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage()
  page.on('console', (message) => { if (message.text().startsWith('world extraction')) console.log(message.text()) })
  await page.goto('http://127.0.0.1:4173/routines')
  const result = await page.evaluate(async ({videoSrc, fps, sampleTimes}) => {
    const {FilesetResolver, PoseLandmarker} = await import('/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs')
    const files = await FilesetResolver.forVisionTasks('/wasm')
    const detector = await PoseLandmarker.createFromOptions(files, {
      baseOptions: {modelAssetPath:'/models/pose_landmarker_full.task', delegate:'GPU'},
      runningMode:'VIDEO', numPoses:1, minPoseDetectionConfidence:0.5,
      minPosePresenceConfidence:0.5, minTrackingConfidence:0.5,
    })
    const video = document.createElement('video')
    video.muted=true; video.playsInline=true; video.preload='auto'; video.src=videoSrc
    document.body.append(video)
    await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject})
    const seek = time => new Promise((resolve,reject)=>{
      if (Math.abs(video.currentTime-time)<0.00001 && video.readyState>=2) {resolve();return}
      const timer=setTimeout(()=>reject(new Error(`seek ${time}`)),10000)
      video.addEventListener('seeked',()=>{clearTimeout(timer);resolve()},{once:true})
      video.currentTime=time
    })
    const times=sampleTimes.length ? sampleTimes : Array.from({length:Math.ceil(video.duration*fps)},(_,i)=>Math.min(i/fps,video.duration-0.03))
    const frames=[]
    let timestamp=0
    for(let i=0;i<times.length;i++){
      const t=times[i]
      await seek(t)
      timestamp+=1000/fps
      const detected=detector.detectForVideo(video,timestamp)
      const world=detected.worldLandmarks[0], image=detected.landmarks[0]
      const pack=points=>points?.map(p=>[p.x,p.y,p.z,p.visibility??0].map(n=>Math.round(n*100000)/100000))??[]
      frames.push({t:Number(t.toFixed(3)),world:pack(world),image:pack(image)})
      if(i%100===0)console.log(`world extraction ${i}/${times.length}`)
    }
    detector.close()
    return {schemaVersion:1,sourceVideo:videoSrc,duration:video.duration,fps,landmarkCount:33,
      provenance:'MediaPipe Pose Landmarker Full single-view world inference; display only; not measured motion capture',
      coordinates:'MediaPipe world metres: x right, y down, z away; hips origin',frames}
  },{videoSrc,fps,sampleTimes})
  await mkdir(path.dirname(output),{recursive:true})
  await writeFile(output,JSON.stringify(result))
  console.log(JSON.stringify({output,frames:result.frames.length,valid:result.frames.filter(f=>f.world.length===33).length}))
} finally {await browser.close()}
