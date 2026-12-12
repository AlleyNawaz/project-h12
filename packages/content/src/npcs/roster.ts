import { z } from "zod";

export const StoryNpcSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.string(),
  position: z.tuple([z.number(), z.number(), z.number()]),
  yawRad: z.number(),
  shirtColor: z.string(),
  pantsColor: z.string(),
  greeting: z.string(),
  dialogueLines: z.array(z.string()).min(1),
  missionId: z.string().optional(),
});

export type StoryNpc = z.infer<typeof StoryNpcSchema>;

export const STORY_NPCS: readonly StoryNpc[] = StoryNpcSchema.array().parse([
  {
    id: "npc_tariq",
    name: "Tariq Mansoor",
    role: "Orientation Coordinator",
    position: [218.0, 0.0, 314.0],
    yawRad: -0.6,
    shirtColor: "#3f5941",
    pantsColor: "#2b2f33",
    greeting: "Welcome to Sector H-12! Ready for the campus walk?",
    dialogueLines: [
      "Welcome to Sector H-12. Notice how clear the Margalla ridge looks from Scholar Avenue today.",
      "Take a look past Civic Hall Plaza first, then hop into the sandstone Touring Sedan parked by the curb.",
      "Drive north to Concordia Commons East whenever you're ready. I'll send 250 Campus Credits to your pass once you check in.",
    ],
    missionId: "m01_orientation",
  },
  {
    id: "npc_saima",
    name: "Dr. Saima Qureshi",
    role: "Embedded Systems Lead",
    position: [-10.0, 0.0, 266.0],
    yawRad: 0.4,
    shirtColor: "#35495e",
    pantsColor: "#24282c",
    greeting: "Our microclimate array needs one last enclosure calibrated.",
    dialogueLines: [
      "Glad you dropped by Computing & Circuits Hall. Our outdoor weather nodes track how campus trees cool Sector H-12 by two to three degrees.",
      "The Architecture Atelier fabricated a weatherproof louver shell for us. Could you bring it over to the Auditorium north terrace?",
      "Use the scooter or sedan if you want to beat the afternoon breeze.",
    ],
    missionId: "m02_circuit_blueprint",
  },
  {
    id: "npc_zara",
    name: "Zara Siddiqui",
    role: "Autumn Festival Producer",
    position: [-202.0, 0.0, 194.0],
    yawRad: 1.2,
    shirtColor: "#b86b35",
    pantsColor: "#2f3338",
    greeting: "Stage acoustics check starts in twenty minutes!",
    dialogueLines: [
      "Concordia Pavilion is buzzing already. We're finalizing the evening student showcase across the main lawns.",
      "Drop the lighting manifest over at the Athletics Pavilion, then get the schedule stamped at Civic Hall.",
      "Golden hour light hits the main colonnade right around 17:30, perfect timing for the stage test.",
    ],
    missionId: "m03_festival_prep",
  },
  {
    id: "npc_hamza",
    name: "Hamza Rehman",
    role: "EV Mobility Club Captain",
    position: [206.0, 0.0, 294.0],
    yawRad: -1.4,
    shirtColor: "#a84432",
    pantsColor: "#212529",
    greeting: "Want to run a clean lap around Indus Loop?",
    dialogueLines: [
      "We run friendly time-trial checkpoints around Scholar Avenue and Indus Loop to benchmark campus EV efficiency.",
      "Watch for pedestrians on the footpaths, stay smooth through the bends, and hit all four amber timing gates.",
    ],
    missionId: "side_indus_trial",
  },
  {
    id: "npc_bilal",
    name: "Bilal Afridi",
    role: "Campus Photo Society",
    position: [198.0, 0.0, 318.0],
    yawRad: 2.3,
    shirtColor: "#5c6449",
    pantsColor: "#2e2c2a",
    greeting: "Try Photo Mode (P) when the sunset catches the travertine!",
    dialogueLines: [
      "Islamabad light changes completely between winter morning haze and late afternoon gold.",
      "Open Photo Mode with P near Knowledge Commons and the Architecture Atelier to complete this week's showcase.",
    ],
    missionId: "side_photo_walk",
  },
]);
