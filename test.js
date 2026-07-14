const fs = require('fs');

const code = fs.readFileSync('index.html', 'utf8');

// We extract the NarrativeEngine and logEvent
const engineMatch = code.match(/const NarrativeEngine = \{[\s\S]*?^\};\n/m);
const logEventMatch = code.match(/function logEvent\([^)]+\) \{[\s\S]*?^\}/m);

if(!engineMatch || !logEventMatch) {
  console.log("Could not extract engine or logEvent");
  process.exit(1);
}

// Global mocks
global.W = {
  eventLog: [],
  eventIdx: { byActor: new Map(), byHouse: new Map(), bySettlement: new Map(), byType: new Map() },
  narrative: { pendingArcs: [], completedArcs: [], abandonedArcs: [], lastScan: 0, lastNarrate: 0 },
  clock: { day: 0 },
  dayTicked: 0,
  notables: [],
  houses: [],
  settlements: [{x:0, z:0, name: 'Capital'}],
  rng: { hist: { random: ()=>0.5 } }
};
global.notable = (id) => global.W.notables.find(n => n.id === id);
global.nName = (n) => "Name_"+n.id;
global.houseName = (id) => "House_"+id;
global.pick = (r, arr) => arr[0];
global.chron = (cls, text, x, z, pri) => console.log(`[CHRON] ${cls}: ${text}`);
global.clamp = (v, mn, mx) => Math.max(mn, Math.min(mx, v));

eval(logEventMatch[0]);
eval(engineMatch[0]);

function test() {
  console.log("=== Running Narrative Tests ===");
  
  // Test Vengeance (A)
  W.notables.push({id: 1, parent: null, alive: false, role: 'head'});
  W.notables.push({id: 2, parent: null, alive: false, role: 'head'});
  W.notables.push({id: 3, parent: 2, alive: true, role: 'head'});
  
  // day 10: 1 kills 2
  W.clock.day = 10;
  logEvent('kill', [1, 2], [1, 2], [], 'in battle');
  
  // day 500: 3 kills 1
  W.clock.day = 500;
  logEvent('kill', [3, 1], [2, 1], [], 'assassination');
  
  NarrativeEngine.scan(550);
  
  const vArc = W.narrative.completedArcs.find(a => a.motif === 'vengeance');
  if(vArc) console.log("✅ Vengeance arc detected");
  else console.log("❌ Vengeance arc missed");
  
  // Test Rise & Fall (B)
  W.clock.day = 1000;
  logEvent('crowned', [4], [3], [], 'crowned');
  W.notables.push({id: 4, parent: null, alive: false, wasMonarch: true});
  W.clock.day = 1200;
  logEvent('kill', [3, 4], [2, 3], [], 'usurped');
  NarrativeEngine.scan(1250);
  const rArc = W.narrative.completedArcs.find(a => a.motif === 'rise_fall');
  if(rArc) console.log("✅ Rise & Fall arc detected");
  else console.log("❌ Rise & Fall missed");
  
  // Narrate it
  NarrativeEngine.narrate(1300);
  console.log("Narrated:", W.narrative.completedArcs.map(a => a.narrated));
}

test();
