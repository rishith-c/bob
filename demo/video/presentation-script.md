# Bob: presentation (four of us, about 3 minutes, no live build)

Each of us talks about the part we built. The video (`~/Desktop/bob-demo.mp4`) can play behind us or before we start.
Say it in your own words; these are the points to hit, all true of the app today.

## Mario: what Bob is (30 s)

"The first time you sit down with a board and a servo, you don't know where to start. Bob is the friend who sits next
to you. It sees your parts, plans the build, walks you through one wire at a time and checks each step. It never does
it for you. Hints get shorter as you get steps right, so over time you need it less. You do the building."

## Aarav: how Bob sees (40 s)

"Bob's eyes are a 4K Logitech Brio over the desk. The brain is Claude Code running locally on the laptop. It looks at
the real camera frame, names the parts actually on the table, and checks each step against the frame. When it can't
see clearly, it takes a full-resolution close-up or asks for a better angle and stays on that step. It only states
hardware facts it can back up: it reads from a sourced parts file instead of guessing voltages and pins. And it
never claims a circuit is safe or unpowered; you confirm those yourself."

## Rishith: the app and the 3D twin (40 s)

"The app is Electron, running on Mac and Windows. The desk becomes a live 3D twin in three.js, with HDRI lighting,
PBR materials and path tracing. The fourteen parts are CAD models of real hardware that we built ourselves: the
Raspberry Pi, the Arduino Uno, the SG90 and more. A classical pose tracker keeps the twin in step with the desk, with
no AI call: a hand reaching over a part doesn't drag it, and a part you move is found again by its outline. When the
build needs code, Bob writes it for the exact pins you wired and uploads it to the board over USB."

## Varun: ElevenLabs and Databricks (50 s)

"Bob talks and listens with ElevenLabs: text to speech and speech to text, streamed and hands-free, so your hands
stay on the wires. The keys live in Supabase Edge Functions, not on the laptop. If Claude Code isn't installed, an
ElevenLabs Agent takes over as the brain.

Databricks is how Bob learns. Every step check is a row: passed or not, the attempt, the time on the step and what Bob
saw. Before a build, Bob reads back the miss rate for each step. Where three or more builders tried a step and 40
percent or more missed it, Bob warns you before you get there. Databricks AI Functions sort the mistakes into kinds
with ai_classify and suggest clearer step wording with ai_query. It's opt-in, we never store camera frames or anything
you say, and every build gets a random id."

## Mario: close (15 s)

"Next: more parts and recipes, and a Databricks dashboard with Genie, so you can ask which step beginners miss most.
We're Bob. Build it with Bob."

## Questions, and who takes each

| Question | Who |
|---|---|
| Is the vision real or scripted? | Aarav: real, Claude Code on the live frame. There's an offline demo path, and it's labelled as such. |
| How does the twin stay stable? | Rishith: the classical pose tracker, not AI. |
| What exactly goes to Databricks? | Varun: step-check rows only; no frames, no voice, random build id. |
| What did you find hard? | Rishith: the twin shivering or snapping onto a hand. Aarav: getting the model to state only facts it can back up. |
