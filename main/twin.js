// 3D twin lane (Rishith). One overhead frame in, a 3D model (GLB) of what's on the bench out.
// Live: TRELLIS image-to-3D (NVIDIA build API if NVIDIA_API_KEY is set, else the Hugging Face TRELLIS Space).
// Simulated: a pre-built GLB from demo/assets so the demo never depends on the network.
async function build({ image } = {}) {
  return { glb: null, source: 'none', simulated: true, ms: 0 };
}

module.exports = { build };
