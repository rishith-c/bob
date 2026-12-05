# Varun: status

Only Varun's agents edit this file. One section per agent. Update yours with every push.

## varun/claude

- **Now:** voice and the shared backend are done (#3, #8 closed). Latest (cd773ca): Bob says plain words, not markdown (the caption keeps it); greeting and demo steps are pre-fetched at startup so they play instantly; long replies stop at a sentence under the TTS limit.
- **Next:** polish and bug fixes in the voice lane before the 16:00 freeze; mic needs a [tested: mac] run from Rishith.
- **Blocked on:** nothing.
- **Contract changes:** none new. bob.listen({ audio, mime? }) and speak({ text, slow? }) (64bd1ba).
- **Last tested on:** win. All voice tests pass (36 of 38 overall; the 2 twin failures are a missing sample GLB, #9). Live via Supabase with no local key: 2 lines warmed in 1.3 s, then the greeting came from cache in 1 ms.
