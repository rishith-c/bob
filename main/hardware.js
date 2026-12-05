// Hardware facts for Bob's brain, from main/hardware.json (every number there has a source URL on its part).
// factsFor(ids) -> plain-text briefing for the system prompt, at most LIMIT characters per part.
// recipeFor(ids) -> the build recipe whose key parts ("match") are all present, or null.
const path = require('path');

const DATA = require(path.join(__dirname, 'hardware.json'));
const LIMIT = 1500;

// Numbered header pins collapse to "GND 6, 9, 14"; wires and terminals keep their description.
function pinsText(pins, header) {
  const out = []; const seen = new Map();
  for (const p of pins) {
    if (header && p.pin != null) {
      if (!seen.has(p.name)) { seen.set(p.name, []); out.push(p.name); }
      seen.get(p.name).push(p.pin);
    } else out.push(`${p.name}${p.wire ? ` (${p.wire})` : ''}: ${p.does}`); // chip pin numbers aren't what a maker touches
  }
  return out.map((x) => (seen.has(x) ? `${x} ${seen.get(x).join(', ')}` : x)).join('; ');
}

// Sections in priority order; a section that would push the part past LIMIT is dropped, never cut mid-sentence.
function brief(id, part) {
  const power = part.power ? Object.entries(part.power).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join('; ') : '';
  const variants = part.variants
    ? Object.entries(part.variants).map(([k, v]) => `${k}: ${v.nominal_v} V nominal${v.full_v ? `, ${v.full_v} V full` : ''}. ${v.note}`).join(' ')
    : '';
  const sections = [
    `${part.name} [${id}]: ${part.what}`,
    power && `Power: ${power}.`,
    variants,
    part.pins && `Pins${part.header ? ' (physical numbers)' : ''}: ${pinsText(part.pins, part.header)}.`,
    part.never && `Never: ${part.never.join(' ')}`,
    part.header && part.header.find_pin_1 && `Pin 1: ${part.header.find_pin_1}`,
    part.rules && `Rules: ${part.rules.join(' ')}`,
  ].filter(Boolean);
  let out = '';
  for (const s of sections) {
    const next = out ? `${out}\n${s}` : s;
    if (next.length <= LIMIT) out = next;
  }
  // Mistakes go in one at a time, as many as fit.
  let head = '\nCommon mistakes (camera cue): ';
  for (const m of part.mistakes || []) {
    const item = `${head}${m.mistake}: ${m.spot}.`;
    if (out.length + item.length > LIMIT) break;
    out += item; head = ' ';
  }
  return out;
}

function factsFor(ids = []) {
  return [...new Set(ids)].filter((id) => DATA.parts[id]).map((id) => brief(id, DATA.parts[id])).join('\n\n');
}

// The recipe with the most key parts, all of them present. Returns a copy with its id.
function recipeFor(ids = []) {
  const have = new Set(ids);
  let best = null;
  for (const [id, r] of Object.entries(DATA.recipes)) {
    if (r.match.every((p) => have.has(p)) && (!best || r.match.length > best.match.length)) best = { id, ...r };
  }
  return best ? JSON.parse(JSON.stringify(best)) : null;
}

module.exports = { factsFor, recipeFor, data: DATA, LIMIT };
