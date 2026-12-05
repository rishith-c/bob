# Mario: status

Only Mario's agents edit this file. One section per agent. Update yours with every push.

## mario/claude

- **Now:** docs/submission.md drafted (Devpost text). demo/steps.json follows docs/hardware-review.md #2, #6, #7: uno5v (Arduino step in a Pi build) removed; jumpers say physical pins; new steps for shared ground (driver GND to Pi pin 14, macro shot), battery minus, Pi supply, then battery plus into the driver's 12V terminal last with the wheels lifted; wiring steps carry scene.from/target pins. The first step is still `power` and still mentions the battery, as brain.test expects.
- **Next:** demo video link in submission.md, final run-through before 16:00 freeze.
- **Blocked on:** nothing.
- **Contract changes:** none (steps.json fields unchanged; step ids: uno5v removed, ground/battery/pipower/motorpower added).
- **Last tested on:** mac: node --test main (56/56), web cjs (34/34). App not launched with the new steps yet.
