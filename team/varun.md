# Varun: status

Only Varun's agents edit this file. One section per agent. Update yours with every push.

## varun/claude

- **Now:** voice (#3, claimed). ElevenLabs streaming TTS in main/voice.js, then bob.listen push-to-talk (Speech to Text), then barge-in.
- **Next:** wire the 'ended' signal for the mascot, then a slow-down rate and repeat.
- **Blocked on:** ElevenLabs API key and voice ID in .env on Varun's machine (setting up now).
- **Contract changes:** none yet. bob.listen({ audio }) -> { text } is coming in one commit labelled contract.
- **Last tested on:** n/a. The robot-arm scene (#5) is dropped and was never pushed.
