// Opt-in live acceptance check. Uses the actual vision implementation and never logs a key.
// Run: node main/vision-check.js [image.jpg] [step-id]
const fs = require('node:fs');
const path = require('node:path');
const { look } = require('./vision');

async function main() {
  if (process.argv.includes('--help')) {
    console.log('Usage: node main/vision-check.js [image.jpg] [step-id]\nDefaults: bundled bracket photo, bracket step. Requires VISION_API_KEY in .env.');
    return;
  }
  try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* optional environment file */ }
  if (!process.env.VISION_API_KEY) {
    console.error('Live check not run: set VISION_API_KEY in the checkout’s .env, then run this command again.');
    process.exitCode = 2;
    return;
  }
  const steps = require('../demo/steps.json');
  const step = steps.find(s => s.id === (process.argv[3] || 'bracket'));
  if (!step) throw new Error('Choose a step id from demo/steps.json.');
  if (step.id === 'power') throw new Error('The power step uses maker confirmation, so it cannot verify the live provider. Choose another step.');
  const file = process.argv[2] ? path.resolve(process.argv[2])
    : path.join(__dirname, '..', 'demo', 'assets', 'images', 'bracket.jpg');
  const bytes = fs.readFileSync(file);
  if (bytes.length > 4 * 1024 * 1024 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error('Provide a JPEG below 4 MiB.');
  }
  const start = Date.now();
  const result = await look({ image: bytes.toString('base64'), step });
  console.log(JSON.stringify({ platform: process.platform, model: process.env.VISION_MODEL || 'gemini-4-hydrogen',
    step: step.id, ms: Date.now() - start, ...result }, null, 2));
  if (result.simulated) process.exitCode = 1;
}

main().catch(() => {
  console.error('Live check failed. Check the image path, step id, and local configuration. No credentials were logged.');
  process.exitCode = 1;
});
