# Legacy FormPilot instructor model

Unmodified model copied from FormPilot-Team/FormPilot PR #63, commit
`f41562b14a29daa842941d4b47aa8c90cf1cbf23`:
`apps/platform/public/assets/digital-human/formpilot-instructor.glb`.

- Size: 12,724,100 bytes
- SHA-256: `c3e6e2d4676cae1f2e567caa44caf27cadfd4722095f3a0cc2ed126e0f76be50`
- Asset provenance in that PR: MakeHuman system assets, exported with MPFB 2.0.18 / Blender 4.5.16 LTS.
- The PR source records the body, skin, eyes, hair, clothes and shoes as CC0 assets:
  https://static.makehumancommunity.org/about/license.html
  https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html
- Source README:
  https://github.com/FormPilot-Team/FormPilot/blob/f41562b14a29daa842941d4b47aa8c90cf1cbf23/apps/platform/docs/experiments/digital-human-character/README.md

This model has 8 skinned meshes, 53 joints and no embedded animations. The Web integration renders it at the unchanged
canonical reference-video time. Baduanjin, Wuqinxi and Yijinjing use the existing local 2D standard-video pose tracks.
Taijiquan instead uses a locally generated MediaPipe Pose Landmarker Full world-pose track at
`/assets/digital-human/taijiquan-world.json`. Its xyz coordinates are single-view model inference, not measured depth,
motion capture, medical movement standards or evidence of teaching-quality acceptance. Weak or missing frames and
shoulder/hip yaw conflicts above 60 degrees leave that digital-human frame unavailable. A missing Taijiquan world track
never silently substitutes flat 2D motion. Adjacent reliable world frames that flip hip/shoulder heading by more than
90 degrees also leave the frame unavailable. The runtime keeps the digital-human-only presentation and does not expose
the hidden reference video as a visual fallback. These display guards are not movement or medical standards and do not
smooth or rewrite the track. The interface no longer shows the “旧版” label without changing this asset's provenance.
This model supplements the #75 transparent video pack and is not an approved motion demonstration.

The CC0 model provenance does not grant redistribution rights for the separate reference-video motion data. Their
existing internal-use status remains unchanged. `*-world.json` is intentionally Git-ignored and generated only for local
internal previews from an authorized restored reference video. Do not commit or publicly distribute those derived tracks,
reference media or comparison captures. No reference media is added to this source change.

To regenerate the local Taijiquan track, restore the controlled standard video, local MediaPipe wasm files and
`public/models/pose_landmarker_full.task`, install project dependencies and Microsoft Edge, then keep
`pnpm dev --host 127.0.0.1 --port 4173` running in `apps/platform`. In a second terminal at the same directory run
`node scripts/extract-presenter-world.mjs`. The script uses Edge's GPU delegate, samples at 10 fps by default and writes
the ignored JSON above. A subsequent local build copies it into the local runtime package; that does not authorize
public redistribution. Full instructions and limitations: `docs/LEGACY_DIGITAL_HUMAN_72.md` in the platform source tree.
