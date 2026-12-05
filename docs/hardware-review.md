# Hardware review: Bob's system prompt and demo/steps.json

Checked 2026-12-05 against `main/hardware.json`, where every number has a source URL. Highest risk first.

1. **Bob has no facts to draw on.** "Only state hardware facts you are sure of" doesn't help a low-effort model that is sure of wrong things (the "plus twelve volts" battery: many L298N modules print "12V" on a terminal as a label). Fix: append `factsFor(plan.parts)` and `recipeFor(seen ids)` from `main/hardware.js` to the prompt, with: "use only voltages, currents and pins from this briefing; otherwise ask the maker to read the label".
2. **Nothing ever gets powered.** "Battery stays disconnected for the whole build" leaves no step that powers the Pi or the motors. Fix: the first step is "unplug everything and tell me when it is". The last steps follow the recipe's `power_on`: the Pi's USB-C supply first, the servo or motor supply last with hands clear. The maker confirms each step.
3. **Servo power from the Pi.** Nothing in the prompt stops Bob from putting the MG996R on Pi pin 2 or 4, and gpiozero's docs even suggest "the 5V pin". The MG996R stalls at 2.5 A; the Pi 4 allows 1.2 A for all USB peripherals. Fix: "motors and servos never take power from a Pi or Arduino pin".
4. **Shared ground is a sentence, not a step.** Fix: when a plan has two supplies, `plan.steps` must include joining the second supply's minus to a controller GND pin (pin 9 in the servo recipe, pin 14 in the rover).
5. **`uno5v`:** an Arduino 5V step inside a Raspberry Pi build. Delete it.
6. **`jumpers`:** pins 11, 13, 15 and 16 are right (GPIO17, 27, 22, 23), but the step should say "physical pins". Add the missing steps: driver GND to Pi pin 14; battery minus to driver GND, then battery plus to VS last; the Pi's USB-C supply.
7. **Only the left motor is wired.** Add the right side, or say the demo stops at one side.
8. **Chassis battery:** with 3.3 V logic the L298 needs at least 5.8 V on VS. 4xAA alkaline sags below that under load, and a 2S LiPo (7.4 V) must never go straight onto a servo.
9. **Demo mismatch:** the live desk is Pi + MG996R, but steps.json describes a chassis. Point the scripted and simulated paths at `recipes["pi4-mg996r-sweep"]`. Its steps carry `ask` and `why`.
