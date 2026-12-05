// Vision lane (Aarav). Turns one overhead frame into what Bob sees.
// Without VISION_API_KEY it returns a simulated answer so the app always runs.
// step is the full step object { id, say, check }; `check` says what should be true in the frame.
async function look({ image, step } = {}) {
  if (!process.env.VISION_API_KEY || !image) {
    return { seen: 'Simulated: I can see the chassis plate and two brackets.', confident: true, simulated: true };
  }
  // TODO(vision): send `image` and `step` to the vision provider and return { seen, confident, ask? }.
  return { seen: 'Vision provider not wired yet.', confident: false, ask: 'Can you confirm what you just did?', simulated: true };
}

module.exports = { look };
