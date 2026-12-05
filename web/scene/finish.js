// Lens finish: ACES on a half-float 4x MSAA target, half-res denoised GTAO for contact shadows, then a mild vignette.
// No depth of field and no grain: every frame is sharp end to end. Pixel ratio fixed at up to 1.5 (no mid-run
// reallocations: a pixel-ratio change rebuilds every target and stalls a frame).
import * as THREE from '../vendor/three/three.module.js';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from '../vendor/three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from '../vendor/three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/three/addons/postprocessing/ShaderPass.js';

export function createFinish(renderer, scene, camera) {
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1, undefined, { radius: 0.022, distanceExponent: 1.4, thickness: 0.01, scale: 1, samples: 12 }, { samples: 8, radius: 5 });
  ao.blendIntensity = 1.0; composer.addPass(ao);
  composer.addPass(new OutputPass());
  const film = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D tDiffuse;varying vec2 vUv;
      void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;vec2 p=(vUv-.5)*vec2(1.2,1.);c*=mix(.92,1.,smoothstep(.95,.3,length(p)));gl_FragColor=vec4(c,1.);}`,
  });
  composer.addPass(film);
  function resize(w, h) {
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
    ao.setSize(Math.round(w * renderer.getPixelRatio() * 0.5), Math.round(h * renderer.getPixelRatio() * 0.5)); // half-res AO, Poisson-denoised: smooth, and a third of the cost
  }
  return {
    composer, ao, resize,
    render() { composer.render(); },
    dispose() { composer.dispose(); for (const p of composer.passes) p.dispose?.(); target.dispose(); },
  };
}
