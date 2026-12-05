# Hardware review: Bob's system prompt and demo/steps.json

Checked 2026-12-05 against `main/hardware.json`, where every number has a source URL. Highest risk first.

1. **Bob has no facts to draw on.** "Only state hardware facts you are sure of" doesn't stop a low-effort model from inventing them. Fix: append `factsFor(plan.parts)` and `recipeFor(seen ids)` from `main/hardware.js` to the prompt, with: "use only voltages, currents and pins from this briefing; otherwise ask the maker to read the label".
2. **Nothing ever gets powered.** "Battery stays disconnected for the whole build" leaves no step that powers the Pi or the motors. Fix: start with "unplug everything and tell me when it is". End with the recipe's `power_on`: the Pi's supply first, the servo or motor supply last with hands clear. The maker confirms each.
3. **Servo power from the Pi.** Nothing stops Bob putting the MG996R on Pi pin 2 or 4; gpiozero's docs even suggest "the 5V pin". The MG996R stalls at 2.5 A; the Pi 4 allows 1.2 A for all USB peripherals. Fix: "motors and servos never take power from a Pi or Arduino pin".
4. **PCA9685 power.** Bob must know that VCC is logic only and comes from Pi pin 1 (3.3 V), never from pin 2 or 4. VCC also feeds the SDA/SCL pull-ups, so 5 V on VCC pulls the Pi's I2C pins above 3.3 V. Servo power goes only into the screw terminal (5 to 6 V, 2.5 A or more); I2C must be on before the code runs.
5. **Shared ground is a sentence, not a step.** Fix: with two supplies, `plan.steps` must join the second supply's minus to a controller GND pin.
6. **`uno5v`:** an Arduino 5V step inside a Raspberry Pi build. Delete it.
7. **`jumpers`:** pins 11, 13, 15 and 16 are right (GPIO17, 27, 22, 23), but the step should say "physical pins". Add the missing steps: driver GND to Pi pin 14; battery minus to driver GND, then plus to VS last; the Pi's USB-C supply.
8. **Chassis battery:** with 3.3 V logic the L298 needs at least 5.8 V on VS. 4xAA alkaline sags below that under load. A 2S LiPo (7.4 V) meets it, but must never go straight onto a servo.
9. **Demo mismatch:** the desk is Pi + PCA9685 + MG996R; steps.json is a chassis. Use `recipeFor(seen ids)`, which picks `pi4-pca9685-mg996r-sweep` when it sees the driver.
