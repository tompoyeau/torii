import type { CatalogueGamePass } from "../types";

/**
 * La page « Game Pass » de la démo web : un extrait du vrai catalogue français du PC Game Pass,
 * relevé le 13 décembre 2026 (titres, studios et jaquettes du Microsoft Store).
 */
const IMAGES = "https://store-images.s-microsoft.com/image/";

/** [produit, titre, studio, jaquette] */
const JEUX: [string, string, string, string][] = [
  ["9NDF1F263RZ4", "ARC Raiders", "Embark Studios", "apps.40178.13550041517005289.7fadc0f3-d2fc-4247-87c6-e0770d2479e6.cd23d778-5a71-4b01-aabc-291325fd514d"],
  ["9NR13RF1V2WV", "The Outlast Trials", "Red Barrels", "apps.24567.13759164993259851.ca32dbce-4ad8-44c6-8fed-a1ac2755954f.ca5d4fb6-39a6-4bc2-ac8a-1bf5404cda29"],
  ["BTC8BR7V276X", "BioShock Infinite: Legacy Edition", "Blind Squirrel Games", "apps.36555.70803643320167611.124bf4f3-f51d-4a9a-8d86-d75f1b18776e.84757452-014f-4196-a702-6f49a8e7975d"],
  ["9NJ383M4K6ZL", "Schedule I", "TVGS", "apps.8429.13684501202546767.ce050213-3a58-445d-abb8-2fc2d6a80480.17dd264f-ef8e-4ab9-a0fd-18b981c9857d"],
  ["9MVJTC8JZ348", "The Precinct", "Fallen Tree Games", "apps.39581.13862545416472195.f9ea3a7d-9298-4be1-a93a-ff6bb4f323f3.92ae24fd-d51f-4006-8fc5-014b53253345"],
  ["9N4NKMXDZCX6", "Football Manager 27", "Sports Interactive", "apps.47586.13984136076613493.b5146129-a992-4e04-8b43-ffa40460c569.40797f8e-48ea-47e2-aab8-9ea6e13f5a79"],
  ["9NRQVQ7ZRM7Z", "FINAL FANTASY VII REMAKE INTERGRADE", "SQUARE ENIX CO., LTD.", "apps.50920.14378305291947412.8d8cbc22-0457-455b-807c-34822c76e54f.91e88811-dea2-4b9e-b0f8-ccebbb29f2aa"],
  ["9NWWL1CBWFCG", "Thronefall", "Mythwright", "apps.6680.14441309410256211.99377474-23f3-49c1-b8b5-99ac2efbc206.679c84e1-8453-4a86-a0d9-73938d5be9ad"],
  ["9MVNCSJ14754", "Mouthwashing", "Wrong Organ", "apps.53631.13855544626090177.00f10a03-a204-4b92-893c-87ea3db07631.14702d75-4bb9-45eb-ab3e-1aa7bec2490b"],
  ["9PNRLJNDPP4G", "The Séance of Blake Manor", "Spooky Doorway", "apps.16621.14338899831126037.225accb3-8e9c-4c00-a01b-619f2e44276d.56c0b677-c7a4-41bb-ba89-862d2a38f74d"],
  ["9N3F1LW9HC6C", "Lost Records: Bloom & Rage", "DON'T NOD", "apps.58711.13933652051346116.c13bbe67-324e-411f-a97e-18de58664521.bbd6062f-adc1-4376-9789-e41b4d4c2706"],
  ["9NBLHDB0WLHZ", "Symphonia 𝄞", "Sunny Peak", "apps.1651.13510847361693800.60401b82-c495-4eb5-9aae-6b84c459941e.d9b56173-9197-4b3b-8202-8d7da7528278"],
  ["9NGLST31DG26", "A Game About Digging A Hole", "DoubleBee, Mi'pu'mi Games", "apps.24203.13643221603035245.ddde7541-3c1c-43b1-8b36-964427f91e73.adc9d42b-63e9-4fae-822c-86eb5c5dae54"],
  ["9NKHKBQJSSC3", "Clone Drone in the Danger Zone", "Doborog Games", "apps.50897.13656707570024266.6eb12281-8416-458c-8123-d1d704e3a0c1.87a46f2d-1c87-4b5c-a3e4-bc1381d4c581"],
  ["9NVC9KWJVLT0", "For The King II", "IronOak Games Inc.", "apps.12766.14401580739712929.1516cf95-6368-4bda-ba63-aea64b42d32f.6302e8ec-135f-48a5-aafc-d560fdf76e40"],
  ["9PBWWQGXVMKC", "Monster Sanctuary", "Moi Rai Games", "apps.65158.14110383629447010.17706117-8769-46af-985e-db557adb3449.75b88921-5c48-4760-8f95-23699fcca15c"],
  ["9PB301R051CQ", "League of Legends", "Riot Games", "apps.18996.14127010465288187.f9de4a96-0ee4-4da3-bf66-d4132b38c599.caf661a7-e0b3-492d-b91b-63627e47283e"],
  ["9NKCCHCFTHV2", "PC VALORANT", "Riot Games", "apps.43432.13663857844271189.005b5800-25c5-439e-8a6e-fdb02b928900.96ac9b34-3c66-40bf-a23c-7251edc524dc"],
  ["9N464X6CT772", "Teamfight Tactics", "Riot Games", "apps.2151.13993220746278015.3cfa64ba-d9fb-4f85-821e-1ed66f33225c.e8c8ed15-317e-4fa7-93f6-c0d9677c9c27"],
  ["9N8KMNW6942X", "Call of Duty: Black Ops 7", "", "apps.22949.14316447222402733.7ce700b1-c1f1-4c72-a33b-ea4a18861dcb.9806a83a-13c1-4c18-8154-a9050cb5b54c"],
  ["9NNFG8BQRCXL", "Call of Duty: Warzone", "", "apps.56274.13739535057760905.64d1d264-ebf5-48f6-a5d3-2ac9c96b636b.787de075-0bde-451b-a3f1-3123e78bc327"],
  ["9WZDNCRFHWD2", "Microsoft Solitaire Collection", "", "apps.9885.9007199266246761.b535414e-52ea-483a-af68-de38ef6ba67a.88dae3b5-ab2a-4ca9-a0a7-762a9b93b548"],
  ["9N431PX143P8", "Forza Horizon 6", "Playground Games", "apps.29856.14202278764680089.8e4c786a-0a1c-4737-a244-0bdfa34aab7b.64883cac-25a8-4715-a0dc-0dd42b0e5435"],
  ["9P36DQX6W9CS", "Overwatch", "Blizzard Entertainment", "apps.52667.64800374430761253.3b08ed79-06c3-413d-b3c8-dff76dd6b7a1.25bb88f5-b943-4198-a9d6-60a734d1e570"],
  ["9NCZ8W65H33V", "Tom Clancy's Rainbow Six Siege - Elite Edition", "", "apps.64537.14130689193256226.8d62f3e9-9ac5-4676-92a5-ea70272f517c.2d0b1811-f305-41e2-8cf2-970b5d66ccc3"],
  ["9PJPCB188SVG", "Subnautica 2", "Unknown Worlds Entertainment, Inc.", "apps.10817.14278055120361213.05cde7c1-588b-4c61-b9b1-c8bb00f314a2.8942c710-7732-4c0c-b401-d76a9d802364"],
  ["9P2VGCTBMM52", "Microsoft Flight Simulator 2024", "Asobo Studio", "apps.59000.14550648823552491.458517e5-6b50-4124-b28b-b87004bdb3d1.961d2dcc-23a2-4997-a317-7237e2d47bbc"],
  ["9N0H62KZ3BXV", "Diablo IV", "Blizzard Entertainment", "apps.50385.13791399313063391.ee2580f0-6742-4993-affa-44a6d3f6e3e6.3e483e38-333e-4b1e-b8ec-c10e60d0a9f6"],
  ["9N4PT8HGCDHQ", "Gears of War: E-Day", "The Coalition", "apps.58579.13978914104035031.46ab30c4-87b3-48d6-9e4a-ed44b301b17a.0c0f53d8-d3af-4c48-a1a6-22b31c4ec463"],
  ["9MW9469V91LM", "Hollow Knight: Edition Coeur-du-Vide", "Team Cherry", "apps.58959.13847644057609868.8865d2a2-5e11-4424-85ce-1db30a161bd9.41ca3834-331c-4d34-b2c9-7dfe318fd168"],
  ["9N116V0599HB", "Hollow Knight: Silksong", "Team Cherry", "apps.21346.13915115277924383.ab2daab8-cb71-4e1a-ad73-9e4a3e87c3f3.508fc374-c9ac-44bf-b71a-9d4b29515e2f"],
  ["9MWR1NC6VQ6L", "Stardew Valley", "ConcernedApe", "apps.51447.13838479673159593.08fca22c-85fe-467d-8f34-cca2715208c0.8a757252-51c8-488e-8a07-044e835983b2"],
  ["9P8DL6W0JBB8", "Hades", "Supergiant Games", "apps.48496.14093828725404571.e8c4fd85-da7e-4c33-9a85-c97c9f3eeb38.fde6f3ed-4a08-4bb8-8240-9cd19e049803"],
  ["9PCR3Z2MSM4T", "Hades II", "Supergiant Games", "apps.16991.14168713998280490.3bef2b54-b349-4934-b798-3138e1ef4c3c.b84aedda-36ac-44cf-a639-3874a4f72a4d"],
  ["BQVQTL3PCH05", "No Man's Sky", "Hello Games", "apps.63540.68818099466568894.c45f3219-f40b-416f-b0ee-34cb9652410f.f4410eab-ad57-480c-8cff-d772b9b255d6"],
  ["9PK087LNGJC5", "Balatro", "LocalThunk Inc.", "apps.51959.14272217582130616.02bf9982-d980-42d9-93e6-372b4b7e36d8.31c1e585-05c9-4f32-b695-4b900c913466"],
  ["9N0P25WJHM8C", "The Alters", "11 bit studios", "apps.7753.13917104365848520.a4bd4730-c578-4118-a439-d16f88dde25a.b8d20204-e6cf-4c18-a714-53e1fbb53591"],
  ["9PD5BM2Z8C4L", "Vampire Survivors", "Poncle", "apps.1373.14160661575041057.92e444db-ebb1-4665-8e17-3322a7fae71d.4492fd1a-717e-4a94-8ace-7c747845bed6"],
  ["9NJ2SFHNCCRV", "Assassin's Creed Valhalla", "UBISOFT MONTREAL", "apps.1547.14585440003614248.9f7109bf-73f7-4bc7-ba61-1eeb006d905a.75930d81-6e85-436d-9b61-1279b8dd9b31"],
  ["9NMS4SFNBGBH", "Dead by Daylight", "Behaviour Interactive Inc.", "apps.26013.13756572830160292.10d79077-02d2-4107-bef1-759fb5bc3109.c11422fc-6bde-40ab-a506-71e18dc67fcf"],
  ["9P55XDLRJDHB", "Battlefield 6", "Battlefield Studios", "apps.65490.14575335752877003.2d45c53a-ed38-497f-93c5-4867ec70c026.442f2292-3d6d-48ab-b463-149082577c43"],
  ["9NP1P1WFS0LB", "Halo Infinite", "343 Industries", "apps.21536.13727851868390641.c9cc5f66-aff8-406c-af6b-440838730be0.68796bde-cbf5-4eaa-a299-011417041da6"],
  ["9NTRS771L8HL", "Disco Elysium - The Final Cut", "ZA/UM", "apps.39372.14408364206805299.40b2a513-7cef-4e75-8752-fd34ccd32aee.5311087f-37bc-45fd-ade6-86a3ad0274b7"],
  ["9NXP44L49SHJ", "Minecraft: Java & Bedrock Edition for", "Mojang/Microsoft Studios", "apps.808.14492077886571533.be42f4bd-887b-4430-8ed0-622341b4d2b0.c8274c53-105e-478b-9f4b-41b8088210a3"],
];

const AJOUTS = ["9NDF1F263RZ4", "9NR13RF1V2WV", "BTC8BR7V276X", "9NJ383M4K6ZL", "9MVJTC8JZ348", "9N4NKMXDZCX6", "9NRQVQ7ZRM7Z", "9NWWL1CBWFCG", "9MVNCSJ14754", "9PNRLJNDPP4G"];
const DEPARTS = ["9N3F1LW9HC6C", "9NBLHDB0WLHZ", "9NGLST31DG26", "9NKHKBQJSSC3", "9NVC9KWJVLT0", "9PBWWQGXVMKC"];
const POPULAIRES = ["9PB301R051CQ", "9NKCCHCFTHV2", "9N464X6CT772", "9N8KMNW6942X", "9NNFG8BQRCXL", "9WZDNCRFHWD2", "9N431PX143P8", "9P36DQX6W9CS", "9N4NKMXDZCX6", "9NCZ8W65H33V", "9PJPCB188SVG", "9P2VGCTBMM52", "9N0H62KZ3BXV", "9N4PT8HGCDHQ"];

export function catalogueDeDemo(): CatalogueGamePass {
  return {
    tous: JEUX.map(([id]) => id),
    ajouts: AJOUTS,
    departs: DEPARTS,
    populaires: POPULAIRES,
    jeux: JEUX.map(([id, titre, studio, image]) => ({
      id,
      titre,
      // « Hollow Knight: Edition Coeur-du-Vide » : le jeu, sans son édition.
      titreCourt: titre.replace(/(:| -) [^:]*(édition|edition|final cut).*$/i, ""),
      studio: studio || null,
      jaquette: `${IMAGES}${image}?w=400`,
      paquet: null,
    })),
  };
}
