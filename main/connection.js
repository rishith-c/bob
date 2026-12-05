// Provider routing stays in main: installed software is not proof of a working login.
function createThink({ brain, agent }) {
  return async function think(req, onSay) {
    req = req && typeof req === 'object' ? req : {};
    let triedAgent = false;
    const tryAgent = async () => {
      triedAgent = true;
      if (!agent.live()) return null;
      const text = typeof req.image === 'string'
        ? '(Bob, not the maker: the parts are laid out under the camera, but Bob cannot see camera frames on this laptop. Say so in a few words, use phase "inventory" with no action, and ask the maker which plan parts are present. Do not claim you saw or verified any part.)'
        : req.text;
      try { return await agent.ask({ text }, { onSay }); } catch { return null; }
    };
    if (!brain.available()) {
      const reply = await tryAgent();
      if (reply) return reply;
    }
    const fallback = await brain.ask(req, { onSay: (text, meta) => {
      if (!meta?.simulated) onSay?.(text);            // don't speak the demo before trying a live fallback
    } });
    if (fallback?.simulated && !triedAgent) {
      const reply = await tryAgent();
      if (reply) return reply;
    }
    if (fallback?.simulated) onSay?.(fallback.say);
    return fallback;
  };
}

module.exports = { createThink };
