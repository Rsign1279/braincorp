# StockTrace — class pitch script

**Event:** class pitch, mock presentation  
**Date:** Friday, Dec 4, 2026  
**Budget:** $0  
**Length:** about 5 minutes

## Before you speak

- Run the public demo (`npm run build`, then open the preview or the deployed URL).
- Leave the tags visible. The aisle is **SIMULATED**. The cart is not built.
- If the live detector has not finished loading, say so and use a sample photo. Those boxes are **RECORDED**.
- Do not claim a partnership, a deployment, or that hardware has been flashed.
- Do not quote an outside statistic. This script does not include any.

## The talk

A display sat in bay A2. It moved to B3. The last trusted sighting is now stale. A scan of the old bay would still look successful if all we required was a scan.

StockTrace is a student prototype that refuses to close that restock until three checks agree. The code on the tote has to be the tote the task asked for. The scale on that slot has to show the lift. A fresh look at the shelf has to see the product in the bay the map now trusts.

The aisle on the screen is simulated. The rules are the same functions our tests call. You can watch one task go from open to verified in story mode, in about a minute. You can also type a product, use a sample shelf drawing, or turn on the camera. If the detector loads, the boxes are from this browser. If it does not, the recorded fallback stays labeled.

The lab is a simulation with assumptions you can edit. It is not a store measurement. It compares marking a task done on a scan alone with requiring the three checks. The chart is computed when you press run, and it shows the seed and the trial count.

What we have not done: we have not built the cart, we have not flashed the firmware, and we have not run this in a store. The drawings and the source are in the repo for a later bench day. That is proposed.

Budget is zero dollars. Thank you.

## If someone asks

- **"Is the robot real?"** No. The scrubber-style machine in the twin is simulated. It only flags a bay stale.
- **"Is the shelf check a real model?"** It is, when the weights have loaded in this browser. Until then you are looking at a recorded result on drawings we generated. The page says which.
- **"Did you measure a store?"** No. Any percentage on the lab screen is from the simulator and the rates sitting next to it.
- **"Can we see the tests?"** Open Inspect and run the 10-run bar, or run `npm test` from the repo.
