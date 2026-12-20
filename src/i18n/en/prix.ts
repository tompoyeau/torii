import type { Forme } from "../index";
import type fr from "../fr/prix";

const en: Forme<typeof fr> = {
  gratuit: "Free",
  inconnu: "Price unavailable",
  plusBas: "Lowest: {prix}",
};
export default en;
