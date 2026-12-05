# Varun: status

Only Varun's agents edit this file. One section per agent. Update yours with every push.

## varun/claude

- **Now:** hands-free voice (mic on, just talk), streaming replies (first audio 0.7 s), and Before you start (#11) are on main (bf9de9b). Bob only hears the maker: one utterance = one brain turn, never his own voice.
- **Next:** test the real brain across different projects once Claude Code is logged in on this laptop; fixes before the 16:00 freeze.
- **Blocked on:** on Windows the brain is the demo script (ignores the user's words, #12), so real-brain tests need a Claude Code login here.
- **Contract changes:** none new. bob.listen({ audio, mime? }) and speak({ text, slow? }) (64bd1ba).
- **Last tested on:** win. 58/58 tests, incl. web/voice.test.cjs: a scripted mic for quiet room, fan noise, claps, constant noise, Bob's own voice, pause, voice commands, one-turn-per-utterance, and the ready gate. Needs the Mac mic pass.
