import assert from "node:assert/strict";
import { test } from "node:test";
import { PAUSE_APRES_REFUS, pauseApresRefus, REFUS_AVANT_PAUSE } from "../src/social.js";

test("les deux premiers refus n'empêchent pas de redemander", () => {
  const instant = 1_000_000;
  assert.equal(pauseApresRefus(null, instant), null);
  assert.equal(pauseApresRefus({ refus: 1, refuse_at: instant }, instant), null);
  assert.equal(pauseApresRefus({ refus: REFUS_AVANT_PAUSE - 1, refuse_at: instant }, instant), null);
});

test("au troisième refus, dix jours de pause, puis la demande repart", () => {
  const refus = { refus: REFUS_AVANT_PAUSE, refuse_at: 1_000_000 };
  assert.equal(PAUSE_APRES_REFUS, 10 * 24 * 3600);
  assert.equal(pauseApresRefus(refus, 1_000_000 + 3600), 1_000_000 + PAUSE_APRES_REFUS);
  assert.equal(pauseApresRefus(refus, 1_000_000 + PAUSE_APRES_REFUS + 1), null);
});
