// Conversation evidence from the attached December 2026 mock pitch, with the
// bench and simulator capabilities stated separately from its Nov 30 QA gate.
const answers = [
  {
    id: "purpose", sourcePages: [1, 3, 4],
    question: "What does StockTrace do?",
    answer: "StockTrace proves that a person put the right item back at the current shelf bay. A scanner can find the gap. StockTrace checks the tote, the product, the bay, the lift and a fresh shelf count before closing the restock.",
    terms: ["what does stocktrace do", "what do you do", "what is stocktrace", "why stocktrace", "tell me about stocktrace", "purpose", "last fifty feet", "what problem", "store problem"],
  },
  {
    id: "stale", sourcePages: [2, 6],
    question: "Why is bay A2 stale?",
    answer: "The cereal display moved in the pitch scenario. A2 was the recorded location, so StockTrace marks it stale. B3 is the current bay. Scanning A2 is refused and the task stays open until the correct bay and the rest of the evidence agree.",
    terms: ["why is bay a2 stale", "stale location", "bay moved", "display moved", "endcap moved", "old bay", "wrong bay", "bay a2", "bay b3", "a2 to b3", "a2", "b3", "stale"],
  },
  {
    id: "verification", sourcePages: [5, 6],
    question: "What evidence closes a restock?",
    answer: "First scan the tote, case and bay QR codes. Then the lit cart slot must show a stable weight drop of at least 60 percent. Within two minutes of placement, read the bay and item QR codes again and have a person confirm the count. Milestone 1 calls for two units.",
    terms: ["what evidence closes", "three checks", "verification gates", "verify a restock", "prove a restock", "when is it verified", "what counts as verified", "how do you verify", "how does it work", "verification", "verified", "evidence"],
  },
  {
    id: "weight", sourcePages: [5, 6],
    question: "What does the weight prove?",
    answer: "The load cell confirms the lift from the lit cart slot. It needs a stable drop of at least 60 percent. QR codes decide item identity, so two lookalike cases can weigh the same and still get different results.",
    terms: ["what does the weight prove", "stable weight drop", "60 percent", "60%", "weight tell", "weight prove", "proves the lift", "weight sensor", "weight", "load cell", "load cells"],
  },
  {
    id: "fresh-shelf", sourcePages: [5, 6],
    question: "How fresh does shelf evidence have to be?",
    answer: "Capture the shelf check within two minutes after placement. Read the bay QR and the item QR from the fresh evidence, then have a person confirm the count. A missing or unreadable code keeps the task open.",
    terms: ["fresh shelf evidence", "fresh shelf check", "how fresh", "2 minutes", "two minutes", "time limit", "shelf count", "who counts", "person confirms", "unreadable qr", "unreadable code", "missing qr"],
  },
  {
    id: "wrong-tote", sourcePages: [6, 7],
    question: "What happens with the wrong tote?",
    answer: "The demo starts by scanning T02 for a task that requires T01. StockTrace refuses the scan and the task stays CLAIMED. Scan T01 and the cereal case code to proceed with loading slot S1.",
    terms: ["wrong tote", "wrong bin", "incorrect tote", "tote mistake", "scan t02", "t02", "t01"],
  },
  {
    id: "wrong-sku", sourcePages: [5, 7],
    question: "Can it catch the wrong product?",
    answer: "Yes. The requested product and the scanned item QR have to match. A lookalike case is refused even when the packaging or the weight seems right. A person can rescan the correct item before proceeding.",
    terms: ["wrong product", "wrong sku", "wrong item", "incorrect product", "wrong cereal", "catch a lookalike", "lookalike", "item identity", "product identity"],
  },
  {
    id: "partial", sourcePages: [6, 7],
    question: "What if I only restock one unit?",
    answer: "Milestone 1 calls for two units. If only one is on the shelf, the task remains open as PARTIAL. A person can complete the restock and confirm the new count with fresh bay and item evidence.",
    terms: ["one unit", "one case", "only one", "not enough", "partial restock", "incomplete count", "short count", "partial", "count of one"],
  },
  {
    id: "hardware-loss", sourcePages: [7, 8],
    question: "What if the hardware disconnects?",
    answer: "Before loading, the task waits for reconnection and a passing tare. During a loaded handoff, cancel and restart. After a confirmed lift, the shelf check can finish and scoring still requires a passing final tare. The deck’s cable-drop evidence came from a mocked serial port.",
    terms: ["hardware loss", "hardware lost", "hardware disconnects", "pull the cable", "cable drop", "cable disconnects", "unplug", "disconnect", "disconnects", "serial dropped", "fake lift"],
  },
  {
    id: "scope", sourcePages: [5, 8, 9],
    question: "What is simulated in the demo?",
    answer: "The pitch's aisle data, weights and task run were simulated on a laptop. This store view also simulates motion, inventory and associate messages. The physical cart design uses a push handle. Live scanner and scale trials and a later robot re-check were separate work in the pitch.",
    terms: ["what is simulated", "what is actually real", "what's real", "is this real", "simulated hardware", "is the cart real", "did you build it", "what is virtual", "simulation", "simulated", "real hardware"],
  },
  {
    id: "scanners", sourcePages: [3, 4, 11],
    question: "How does this fit with shelf-scanning robots?",
    answer: "A shelf scanner can spot a gap or misplaced product. Backroom tools can help find the case. StockTrace adds evidence that a person put the required items back at the current bay. A robot alert could open a restock task in a future design.",
    terms: ["shelf scanning robots", "shelf scanners", "existing scanners", "existing robots", "fit with robots", "compete with robots", "finds the gap", "backroom tools", "complement", "inventory robotics"],
  },
  {
    id: "re-check", sourcePages: [9, 11],
    question: "What would a future robot re-check do?",
    answer: "In the proposal, a robot's next pass would check the bay after the person restocked it. A separate robot observation could also open a task or flag a stale location. The pitch presents these as future integrations.",
    terms: ["future robot re check", "robot re check", "after restock recheck", "robot recheck", "future integration", "robot alert", "future robot", "robotics platform", "later robot", "next pass", "recheck"],
  },
  {
    id: "qa", sourcePages: [8, 12],
    question: "What had passed by the Nov 30 pitch gate?",
    answer: "At the Nov 30 pitch checkpoint, the deck recorded 171 out of 171 automated tests and 10 out of 10 Milestone 1 runs, including three wrong-tote challenges. Those were laptop runs with simulated hardware. The firmware had compiled, and physical flashing was still ahead.",
    terms: ["nov 30 pitch gate", "nov 30", "what had passed", "what have you tested", "has it been tested", "how did you test", "automated tests", "qa rounds", "qa gate", "milestone runs", "171/171", "10/10", "test results", "test count", "tests", "tested"],
  },
  {
    id: "hardware-next", sourcePages: [9, 10],
    question: "What hardware does the prototype need?",
    answer: "The pitch calls for a real ESP32, two load cells and USB serial, then a printed cart and trials with an observer. The hardware breakdown shows the Pi 5, the ESP32, one HX711 and load cell per slot, and how they attach to the cart.",
    terms: ["what hardware does", "hardware do you need", "physical parts", "print the cart", "hardware prototype", "how to build", "what's next", "what is next", "hardware next", "esp32", "hx711", "raspberry pi"],
  },
  {
    id: "ask", sourcePages: [10],
    question: "What is the team asking for?",
    answer: "The team is asking for feedback on the evidence layer, help with 3D printing and parts for the physical demo, and advice on the proposed robot re-check. The pitch budget is zero dollars and the ask is for practical help and feedback.",
    terms: ["what is the team asking for", "your ask", "pitch ask", "pitch’s ask", "the ask", "ask for", "how can we help", "3d printing and parts", "printing help", "hardware help", "parts and feedback", "funding", "feedback", "partnership", "budget"],
  },
];

const normalize = value => value.toLowerCase()
  .replace(/[’']/g, "")
  .replace(/\b([abst])[-–](\d{1,2})\b/g, "$1$2")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

export const pitchAnswers = Object.freeze(answers.map(entry => Object.freeze({
  ...entry,
  sourcePages: Object.freeze(entry.sourcePages),
  terms: Object.freeze(entry.terms),
})));

const prompts = new Map(pitchAnswers.map(entry => [normalize(entry.question), entry]));
const phrases = pitchAnswers.flatMap(entry => entry.terms.map(normalize)
  .map(phrase => ({ text: ` ${phrase} `, score: phrase.length + 8 * phrase.split(" ").length, entry })))
  .sort((a, b) => b.score - a.score);

export function matchPitchQuestion(input) {
  if (typeof input !== "string") return null;
  const query = normalize(input.slice(0, 480));
  if (!query) return null;
  const padded = ` ${query} `;
  return prompts.get(query) ?? phrases.find(({ text }) => padded.includes(text))?.entry ?? null;
}
