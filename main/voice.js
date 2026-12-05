// Voice lane (Varun). Text in, ElevenLabs audio out.
// Without ELEVENLABS_API_KEY it returns no audio; the page still shows the line as text.
async function speak({ text } = {}) {
  if (!process.env.ELEVENLABS_API_KEY || !text) return { audio: null, simulated: true };
  // TODO(voice): call ElevenLabs text-to-speech with ELEVENLABS_VOICE_ID and return { audio: base64 mp3, simulated: false }.
  return { audio: null, simulated: true };
}

module.exports = { speak };
