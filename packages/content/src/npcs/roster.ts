import { z } from "zod";

export const NpcDistrictSchema = z.enum([
  "h12_campus_core",
  "south_ring_quarry",
  "mehr_bazaar",
  "darya_works",
]);
export type NpcDistrict = z.infer<typeof NpcDistrictSchema>;

export const NpcModelKeySchema = z.enum([
  "man_casual",
  "man_casual2",
  "man_suit",
  "man_worker",
  "man_adventurer",
  "woman_casual",
  "woman_formal",
  "woman_suit",
  "woman_adventurer",
]);
export type NpcModelKey = z.infer<typeof NpcModelKeySchema>;

export const LanguageReviewStatusSchema = z.enum([
  "english_only",
  "draft_pending_reviewer",
  "reviewed",
]);
export type LanguageReviewStatus = z.infer<typeof LanguageReviewStatusSchema>;

export const DialogueMissionActionSchema = z.enum([
  "accept",
  "decline",
  "accept_timed",
  "accept_untimed",
  "decline_sparring",
  "share_credit_tariq",
  "ask_zoya_present",
]);
export type DialogueMissionAction = z.infer<typeof DialogueMissionActionSchema>;

export const DialogueChoiceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  nextNodeId: z.string().min(1).optional(),
  relationshipDelta: z.number().int().min(-100).max(100),
  worldFlag: z.string().min(1).optional(),
  missionAction: DialogueMissionActionSchema.optional(),
  replyText: z.string().min(1),
});
export type DialogueChoice = z.infer<typeof DialogueChoiceSchema>;

export const DialogueNodeSchema = z.object({
  id: z.string().min(1),
  speaker: z.string().min(1),
  localizationKey: z.string().min(1),
  text: z.string().min(1),
  urduDraftText: z.string().min(1).optional(),
  subtitleDurationSec: z.number().positive(),
  choices: z.array(DialogueChoiceSchema).optional(),
});
export type DialogueNode = z.infer<typeof DialogueNodeSchema>;

export const RelationshipGreetingsSchema = z.object({
  warm: z.string().min(1),
  neutral: z.string().min(1),
  cool: z.string().min(1),
});
export type RelationshipGreetings = z.infer<typeof RelationshipGreetingsSchema>;

export const StoryNpcSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: z.string().min(1),
  position: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
  yawRad: z.number().finite(),
  shirtColor: z.string().min(1),
  pantsColor: z.string().min(1),
  greeting: z.string().min(1),
  dialogueLines: z.array(z.string().min(1)).min(1),
  missionId: z.string().min(1).optional(),
  age: z.number().int().min(18).default(22),
  hometown: z.string().min(1).default("Islamabad"),
  district: NpcDistrictSchema.default("h12_campus_core"),
  wardrobeBrief: z.string().min(1).default("Everyday contemporary campus wear."),
  personalityNotes: z.string().min(1).default("Grounded adult resident of Sector H-12."),
  modelKey: NpcModelKeySchema.default("man_casual"),
  languageReviewStatus: LanguageReviewStatusSchema.default("english_only"),
  directionsHint: z.string().min(1).optional(),
  dialogueNodes: z.array(DialogueNodeSchema).optional(),
  relationshipGreetings: RelationshipGreetingsSchema.optional(),
});

export type StoryNpc = z.infer<typeof StoryNpcSchema>;

export const STORY_NPCS: readonly StoryNpc[] = StoryNpcSchema.array().parse([
  {
    id: "npc_tariq",
    name: "Tariq Ilyas",
    role: "Engineering Student",
    age: 22,
    hometown: "Rawalpindi",
    district: "h12_campus_core",
    position: [218.0, 0.0, 314.0],
    yawRad: 1.98,
    shirtColor: "#425846",
    pantsColor: "#2d3238",
    modelKey: "man_casual",
    wardrobeBrief: "Loose olive cotton shirt with rolled cuffs, dark jeans, and a worn canvas backpack.",
    personalityNotes:
      "Practical builder who is quick with self-deprecating humor once relaxed, but clearly uncomfortable asking anyone for a favor.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Take the road west past Knowledge Commons to reach Sana's workshop at the Mehr Bazaar Connector, or walk just southwest across the tiles to Naveed's Chai & Courtyard Canteen.",
    greeting: "Hey. If you have a minute, I promise this is not another half-baked circuit board.",
    dialogueLines: [
      "The tilt bracket on our society showcase frame snapped right before setup. Classic timing.",
      "Sana Mirza over by the Mehr Bazaar workshop cut a replacement steel mount for us, and I cannot leave these power leads unattended.",
      "No rush if you want an easy ride there and back, or we can run it on the rehearsal clock if you want the express challenge.",
    ],
    missionId: "m02_showcase_borrowed_time",
    relationshipGreetings: {
      warm: "Good timing. My multimeter stopped lying to me five minutes ago, so today is looking up.",
      neutral: "Hey. Trying to keep three loose brackets from ruining tonight's table setup.",
      cool: "Look, I can manage the wiring myself if you are busy. No need to stay.",
    },
    dialogueNodes: [
      {
        id: "tariq_intro",
        speaker: "Tariq Ilyas",
        localizationKey: "npc.tariq.intro",
        text: "I hate asking, honestly. The aluminum joint on our showcase frame cracked clean through, and Sana already finished a machined spare at the Mehr Bazaar connector.",
        urduDraftText:
          "Yaar, maangte hue ajeeb lagta hai, par showcase frame ka bracket toot gaya hai. Sana ne Mehr Bazaar workshop par naya piece tayar rakha hai.",
        subtitleDurationSec: 5.5,
        choices: [
          {
            id: "tariq_accept_timed",
            label: "I will take the express run before rehearsal check.",
            nextNodeId: "tariq_timed_brief",
            relationshipDelta: 8,
            worldFlag: "m02_branch_timed",
            missionAction: "accept_timed",
            replyText:
              "Serious? Alright, once Sana hands you the bracket, watch the west detour bend. If we beat rehearsal check I owe you chai.",
          },
          {
            id: "tariq_accept_untimed",
            label: "I will fetch it at a steady pace, no timer.",
            nextNodeId: "tariq_untimed_brief",
            relationshipDelta: 6,
            worldFlag: "m02_branch_untimed",
            missionAction: "accept_untimed",
            replyText:
              "Honestly, steady is smarter. No point bending a new steel bracket in traffic. Take the west connector whenever you are ready.",
          },
          {
            id: "tariq_decline",
            label: "Not right now. I will check back later.",
            relationshipDelta: 0,
            missionAction: "decline",
            replyText:
              "Fair enough. I will tape the housing shut and look busy here until you swing back.",
          },
        ],
      },
      {
        id: "tariq_timed_brief",
        speaker: "Tariq Ilyas",
        localizationKey: "npc.tariq.timed_brief",
        text: "Sana's desk is right at the Mehr Bazaar connector west of Computing Hall. Grab the bracket, cut back clean, and we bolt it right here.",
        subtitleDurationSec: 4.8,
      },
      {
        id: "tariq_untimed_brief",
        speaker: "Tariq Ilyas",
        localizationKey: "npc.tariq.untimed_brief",
        text: "Sana knows it is under the society name. Bring it back whenever you pass the plaza and we will assemble the display together.",
        subtitleDurationSec: 4.5,
      },
      {
        id: "tariq_m04_study",
        speaker: "Tariq Ilyas",
        localizationKey: "npc.tariq.m04_study",
        text: "Hira sent you, right? Tell her I have two control-systems problems left, then I am jogging straight to the lawn.",
        urduDraftText:
          "Hira ne bheja hai na? Usey kehna bas do sawal rehte hain, phir seedha ground pahunch raha hoon.",
        subtitleDurationSec: 4.4,
      },
    ],
  },
  {
    id: "npc_bilal",
    name: "Bilal Qureshi",
    role: "Graduate Commuter",
    age: 24,
    hometown: "Faisalabad",
    district: "h12_campus_core",
    position: [221.5, 0.0, 297.0],
    yawRad: 0.25,
    shirtColor: "#52604c",
    pantsColor: "#363834",
    modelKey: "man_casual2",
    wardrobeBrief:
      "Pressed shalwar kameez layered under a practical commuter jacket, with a fastened full-face helmet when riding.",
    personalityNotes:
      "Careful with fuel and upkeep budgets, generous with spanners and practical advice, prefers quiet one-on-one coaching over crowds.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Follow Scholar Avenue straight north past Civic Hall to reach the Athletics Sports Lawn, or ride southwest out to the off-campus South Ring Quarry Arena once you finish your warm-up loop.",
    greeting: "Check tire pressure before you turn the key. Saves fuel and saves your rims.",
    dialogueLines: [
      "Good bike, quiet engine. Most new riders rush the first straight and grab the front brake too hard.",
      "Take either the commuter 125 or the touring bike parked by the curb. Keep the first loop smooth along the closed practice straight.",
      "No clock on your first run. Brake cleanly at the north marker, lean through the turn gate, and park back here on foot.",
    ],
    missionId: "m01_first_ride",
    relationshipGreetings: {
      warm: "Good to see you. Spanners are in the saddlebag if your chain ever feels slack.",
      neutral: "Road surface is clean today. Good time for a calm practice lap.",
      cool: "Respect the curb lanes and we are fine. Bikes cost too much to fix twice.",
    },
    dialogueNodes: [
      {
        id: "bilal_intro",
        speaker: "Bilal Qureshi",
        localizationKey: "npc.bilal.intro",
        text: "If you are taking one of the motorcycles out on campus, do the short closed loop with me first. Straight brake check, one sweeping left, then park clean.",
        urduDraftText:
          "Agar bike nikalni hai toh pehle chhota practice loop kar lo. Seedha brake check, ek smooth mor, aur phir aaram se wapas park.",
        subtitleDurationSec: 5.2,
        choices: [
          {
            id: "bilal_accept_ride",
            label: "Show me the loop. I will take the bike out now.",
            nextNodeId: "bilal_briefing",
            relationshipDelta: 8,
            missionAction: "accept",
            replyText:
              "Good. No timer today. Smooth throttle off the plaza, steady braking before the turn, and dismount back in the bay.",
          },
          {
            id: "bilal_decline_ride",
            label: "Maybe later. I want to walk the plaza first.",
            relationshipDelta: 0,
            missionAction: "decline",
            replyText:
              "No problem. Helmet stays on the mirror here whenever you feel like practicing.",
          },
        ],
      },
      {
        id: "bilal_briefing",
        speaker: "Bilal Qureshi",
        localizationKey: "npc.bilal.briefing",
        text: "Look where you want the front tire to go, not at the curb. Once you clear the turn gate, pull back beside the stand and step off.",
        subtitleDurationSec: 4.6,
      },
    ],
  },
  {
    id: "npc_amina",
    name: "Amina Rauf",
    role: "Architecture Student",
    age: 23,
    hometown: "Multan",
    district: "h12_campus_core",
    position: [211.5, 0.0, 304.5],
    yawRad: 1.1,
    shirtColor: "#8f5542",
    pantsColor: "#2e2b29",
    modelKey: "woman_casual",
    wardrobeBrief:
      "Structured terracotta kurta, straight dark trousers, individually draped woven dupatta, and a hardbound A5 sketchbook.",
    personalityNotes:
      "Observant about proportion and daylight, blunt when framing or craft is careless, deeply appreciative of patient work.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Knowledge Commons Plaza opens right in front of the colonnade here. Walk north along Scholar Avenue to frame Civic Hall, or head west toward Concordia West Pavilion for quieter shaded facades.",
    greeting: "Stand two steps left. The shadow line on the travertine makes more sense from there.",
    dialogueLines: [
      "Half the photos posted from this campus are tilted phone snaps taken without checking the cornice line.",
      "I need three clean public-space reference frames for our student exhibition: Knowledge Commons facade, Civic Hall colonnade, and the Design Atelier courtyard.",
      "Keep to open public courtyards only, face each building squarely in Photo Mode, and bring the set back so we can pick where to hang them.",
    ],
    missionId: "m03_place_worth_drawing",
    relationshipGreetings: {
      warm: "You actually check your verticals now. That puts you ahead of half my studio section.",
      neutral: "Afternoon light is finally softening. Decent window for facade studies.",
      cool: "If you are going to rush the framing, save your shutter clicks.",
    },
    dialogueNodes: [
      {
        id: "amina_intro",
        speaker: "Amina Rauf",
        localizationKey: "npc.amina.intro",
        text: "I am putting together a small public-architecture board for the evening showcase. Three open campus elevations, cleanly framed, no clipped roofs and no private spaces.",
        urduDraftText:
          "Evening showcase ke liye teen public campus buildings ki saaf tasveerein chahiye. Seedhi framing, koi private area nahi.",
        subtitleDurationSec: 5.4,
        choices: [
          {
            id: "amina_accept_walk",
            label: "Give me the three viewpoints. I will shoot them properly.",
            nextNodeId: "amina_shot_list",
            relationshipDelta: 8,
            missionAction: "accept",
            replyText:
              "Knowledge Commons facade, Civic Hall colonnade, and the Atelier courtyard. Point the lens straight at the facade, not into a tree trunk.",
          },
          {
            id: "amina_decline_walk",
            label: "I will catch up once the light shifts.",
            relationshipDelta: 0,
            missionAction: "decline",
            replyText:
              "Fine. The stone looks better closer to golden hour anyway. Come back when you have your camera ready.",
          },
        ],
      },
      {
        id: "amina_shot_list",
        speaker: "Amina Rauf",
        localizationKey: "npc.amina.shot_list",
        text: "If you have to step away mid-walk, keep the approved shots on your card. There is no reason to reshoot a clean frame.",
        subtitleDurationSec: 4.5,
      },
      {
        id: "amina_venue_choice",
        speaker: "Amina Rauf",
        localizationKey: "npc.amina.venue_choice",
        text: "Those three frames actually hold together as a sequence. Where should we pin the exhibition boards for tonight?",
        subtitleDurationSec: 4.6,
        choices: [
          {
            id: "amina_venue_knowledge_commons",
            label: "Hang them by Knowledge Commons so everyone walking past sees them.",
            relationshipDelta: 10,
            worldFlag: "amina_venue_knowledge_commons",
            replyText:
              "Good call. More foot traffic from outside architecture, and the stone arcade keeps the glare off the prints.",
          },
          {
            id: "amina_venue_atelier_courtyard",
            label: "Set them in the Design Atelier courtyard where people linger.",
            relationshipDelta: 8,
            worldFlag: "amina_venue_atelier_courtyard",
            replyText:
              "Quieter light, better space to step back and read the drawings. I will book two easels under the overhang.",
          },
        ],
      },
    ],
  },
  {
    id: "npc_hira",
    name: "Hira Shah",
    role: "Computer Science Student",
    age: 21,
    hometown: "Abbottabad",
    district: "h12_campus_core",
    position: [216.0, 0.0, -4.0],
    yawRad: -1.35,
    shirtColor: "#35536b",
    pantsColor: "#22262b",
    modelKey: "woman_adventurer",
    wardrobeBrief:
      "Lightweight navy zip sports jacket over a breathable everyday shirt, dark athletic joggers, and worn futsal trainers.",
    personalityNotes:
      "Fast dry wit, plays campus futsal religiously, habitually finishes other people's sentences half a beat early.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Head straight south down Scholar Avenue past Civic Hall to get back to Knowledge Commons Plaza and Naveed's Chai & Courtyard Canteen.",
    greeting: "Five minutes to kickoff and half my squad is either debugging or buying samosas.",
    dialogueLines: [
      "Before you say you just walked past, yes, I do need a hand rounding up the five-a-side roster.",
      "Tariq is buried in notes back by the plaza, and our winger is probably still sitting at Naveed's cafeteria kiosk.",
      "Check in on Tariq, decide whether to drag our winger off their chai break or let them rest, then get back here for the drill.",
    ],
    missionId: "m04_five_minutes_match",
    relationshipGreetings: {
      warm: "Look who actually shows up on time. Next match you are taking first kickoff.",
      neutral: "Cones are already down. Five-a-side runs faster when everyone moves.",
      cool: "We played short-handed anyway. Good cardio, honestly.",
    },
    dialogueNodes: [
      {
        id: "hira_intro",
        speaker: "Hira Shah",
        localizationKey: "npc.hira.intro",
        text: "We have five minutes before the Athletics lawn fills up. Grab Tariq from his study bench, check Naveed's kiosk for our missing winger, and sprint back.",
        urduDraftText:
          "Paanch minute hain match shuru hone mein. Tariq ko bulao, Naveed ke kiosk par check karo, aur jaldi wapas lawn par aao.",
        subtitleDurationSec: 5.0,
        choices: [
          {
            id: "hira_accept_match",
            label: "On it. Keep the cones warm.",
            nextNodeId: "hira_drill_note",
            relationshipDelta: 8,
            missionAction: "accept",
            replyText:
              "Already warming up. And if someone is halfway through their chai at Naveed's, your call whether we play full squad or four-a-side.",
          },
          {
            id: "hira_decline_match",
            label: "Catch me next round. I am tied up right now.",
            relationshipDelta: 0,
            missionAction: "decline",
            replyText:
              "No stress. We will drill passing triangles until you circle back.",
          },
        ],
      },
      {
        id: "hira_drill_note",
        speaker: "Hira Shah",
        localizationKey: "npc.hira.drill_note",
        text: "Full roster or compact four-a-side, either way we get ten clean minutes on the turf before sunset.",
        subtitleDurationSec: 4.0,
      },
    ],
  },
  {
    id: "npc_sana",
    name: "Sana Mirza",
    role: "Workshop Designer",
    age: 25,
    hometown: "Islamabad",
    district: "mehr_bazaar",
    position: [-18.0, 0.0, 254.0],
    yawRad: 1.1,
    shirtColor: "#3e4b59",
    pantsColor: "#25292e",
    modelKey: "woman_suit",
    wardrobeBrief:
      "Durable slate utility overshirt over neat studio workwear, tied-back hair, and a brass caliper clipped to her pocket.",
    personalityNotes:
      "Confident and direct with customers, holds tight fabrication tolerances, consistently overworks and forgets lunch.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Take the connector road east to get back to Knowledge Commons Plaza, or continue west from Mehr Bazaar Connector to reach Concordia West Pavilion.",
    greeting: "If it is about a custom steel cut, give me the drawing number first.",
    dialogueLines: [
      "Tariq's bracket is already deburred, wrapped, and tagged on the bench. Four millimeters thicker than the brittle original.",
      "Tell him to torque the bolts evenly this time instead of leaning on one side.",
      "Yes, I know it is past two and I missed lunch again. Once this batch clears, I will eat.",
    ],
    relationshipGreetings: {
      warm: "Good timing. And yes, before you ask, I actually ate before starting the afternoon cuts.",
      neutral: "Bench is busy today. What part are you picking up?",
      cool: "Specs first, chat later. I have three fabrications due before Maghrib.",
    },
    dialogueNodes: [
      {
        id: "sana_pickup",
        speaker: "Sana Mirza",
        localizationKey: "npc.sana.pickup",
        text: "Here is Tariq's showcase bracket. Milled from leftover bar stock, bolts bagged inside. Anything else from Mehr Bazaar?",
        urduDraftText:
          "Yeh raha Tariq ka bracket, bolts andar bag mein hain. Mehr Bazaar se aur kuch chahiye tha?",
        subtitleDurationSec: 4.8,
        choices: [
          {
            id: "sana_remind_lunch",
            label: "Thanks. Please actually take ten minutes for lunch before evening rush.",
            relationshipDelta: 10,
            worldFlag: "reminded_sana_lunch",
            replyText:
              "Caught me. Fine, I am ordering a plate from the corner stall as soon as you clear the doorway. Drive smooth with that mount.",
          },
          {
            id: "sana_quick_thanks",
            label: "Clean work. I will get this straight back to Tariq.",
            relationshipDelta: 4,
            replyText:
              "Appreciate it. Tell him the washers are stainless, so do not lose them on the tiles.",
          },
        ],
      },
    ],
  },
  {
    id: "npc_faraz",
    name: "Faraz Nadeem",
    role: "South Ring Event Organizer",
    age: 27,
    hometown: "Lahore",
    district: "south_ring_quarry",
    position: [-314.0, 0.0, 362.0],
    yawRad: 0.25,
    shirtColor: "#9c4e2e",
    pantsColor: "#23272c",
    modelKey: "man_adventurer",
    wardrobeBrief:
      "Original rust-and-charcoal South Ring event marshal jacket, lanyard pass, and sturdy quarry boots.",
    personalityNotes:
      "Delivers big theatrical loudspeaker announcements for closed-course runs, strict about barriers and safety gear, awkwardly brief in casual small talk.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Exit the South Ring Quarry Arena gate and follow the perimeter road northeast to return to Concordia West Pavilion, the Mehr Bazaar Connector, and Knowledge Commons Plaza.",
    greeting: "Welcome to the South Ring Quarry Proving Grounds! Helmet strapped, tires checked, cones respected.",
    dialogueLines: [
      "Everything out here stays strictly inside the South Ring quarry walls. Campus stays quiet; this is where we run closed-course timed lines and padded sparring.",
      "Once you pass my safety briefing, clear the three quarry driving gates in order. Any campus vehicle works.",
      "After the finish arch, we have an optional non-lethal sparring ring open. If you prefer driving only, say the word and your course result still stands.",
    ],
    missionId: "m05_south_ring_invitation",
    relationshipGreetings: {
      warm: "Good lines out there last run. Uh, anyway. Track is swept and ready.",
      neutral: "South Ring gates are live. Check the barrier markers before you accelerate.",
      cool: "Safety rules are non-negotiable here. Stay inside the cones.",
    },
    dialogueNodes: [
      {
        id: "faraz_intro",
        speaker: "Faraz Nadeem",
        localizationKey: "npc.faraz.intro",
        text: "Welcome to South Ring! Closed-course tarmac, gravel hairpins, full marshals on every corner. Ready for the safety briefing and a clean three-gate run?",
        urduDraftText:
          "South Ring mein khush aamdeed! Closed-course track aur har mor par safety cones hain. Briefing ke baad teen gates clear karne hain.",
        subtitleDurationSec: 5.4,
        choices: [
          {
            id: "faraz_accept_course",
            label: "Sign me in. I am ready for the safety briefing.",
            nextNodeId: "faraz_safety_rules",
            relationshipDelta: 8,
            missionAction: "accept",
            replyText:
              "Brilliant. Three gates: East Rise, South Hairpin, Apex Finish Arch. Stay inside the quarry perimeter and keep it composed.",
          },
          {
            id: "faraz_decline_course",
            label: "Just scouting the quarry today. I will run it later.",
            relationshipDelta: 0,
            missionAction: "decline",
            replyText:
              "Right. Sure. Cones are not going anywhere. Uh, see you around.",
          },
        ],
      },
      {
        id: "faraz_safety_rules",
        speaker: "Faraz Nadeem",
        localizationKey: "npc.faraz.safety_rules",
        text: "Remember: sparring in the center ring after the driving gates is strictly optional and padded. Driving alone counts as a full run.",
        subtitleDurationSec: 4.8,
        choices: [
          {
            id: "faraz_opt_sparring",
            label: "I will step into the padded sparring ring after the drive.",
            relationshipDelta: 6,
            worldFlag: "accepted_south_ring_sparring",
            replyText:
              "Great energy. Complete the three driving gates first, then tap gloves in the center pad.",
          },
          {
            id: "faraz_decline_sparring",
            label: "Skip the sparring ring for me. Keep my driving run on the board.",
            relationshipDelta: 4,
            worldFlag: "declined_south_ring_sparring",
            missionAction: "decline_sparring",
            replyText:
              "Copy that, driving-only entry logged. Your closed-course time stays right on the board.",
          },
        ],
      },
    ],
  },
  {
    id: "npc_zoya",
    name: "Zoya Malik",
    role: "Literature Student & Society Host",
    age: 22,
    hometown: "Karachi",
    district: "h12_campus_core",
    position: [-196.0, 0.0, 198.0],
    yawRad: 1.2,
    shirtColor: "#8b4a43",
    pantsColor: "#292c31",
    modelKey: "woman_formal",
    wardrobeBrief:
      "Contemporary muted maroon overshirt, tailored dark trousers, woven tote bag, and a clipped showcase cue sheet.",
    personalityNotes:
      "Generous listener with crisp stage poise, quietly irritated whenever clubs expect her to mediate everyone else's dropped deadlines.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Follow the eastbound walkway past the Mehr Bazaar Connector to reach Civic Hall and Knowledge Commons Plaza, or head southwest from Concordia West Pavilion toward the South Ring Quarry Arena.",
    greeting: "Before you ask, no, I am not mediating the sound team's argument again. Tell me what you actually need.",
    dialogueLines: [
      "Concordia Pavilion is finally set, and the evening showcase actually looks like something worth attending.",
      "Once Tariq's repaired display is brought over and staged at the society plaza, we are ready to open the microphones.",
      "When we go onstage, you can bring Tariq up to share credit, let me introduce the whole build, or skip the speeches straight to free roam.",
    ],
    missionId: "m06_evening_showcase",
    relationshipGreetings: {
      warm: "It is refreshing working with someone who brings solutions instead of a new schedule fire.",
      neutral: "Evening lineup is tight, but the courtyard acoustics are holding up.",
      cool: "Please do not drop another last-minute favor on my clipboard tonight.",
    },
    dialogueNodes: [
      {
        id: "zoya_intro",
        speaker: "Zoya Malik",
        localizationKey: "npc.zoya.intro",
        text: "You helped pull half of tonight's showcase together already. Help me bring Tariq's repaired display to the society plaza stage and we can open the evening cleanly.",
        urduDraftText:
          "Aaj ke showcase ka aadha kaam toh aap pehle hi sambhal chuke hain. Tariq ka repaired display stage par le aayein toh shaam shuru karein.",
        subtitleDurationSec: 5.4,
        choices: [
          {
            id: "zoya_accept_showcase",
            label: "Let us get the display onstage and finish strong.",
            nextNodeId: "zoya_stage_choice",
            relationshipDelta: 8,
            missionAction: "accept",
            replyText:
              "Thank you. Pick up the repaired rig from the workshop bay, set it at the plaza stage, and tell me how you want the introduction handled.",
          },
          {
            id: "zoya_decline_showcase",
            label: "Give me a few minutes first. I will come right back.",
            relationshipDelta: 0,
            missionAction: "decline",
            replyText:
              "Of course. Better to take five minutes than trip over power cables onstage.",
          },
        ],
      },
      {
        id: "zoya_stage_choice",
        speaker: "Zoya Malik",
        localizationKey: "npc.zoya.stage_choice",
        text: "Lights are steady and the courtyard is filling in. How do you want to open the showcase presentation?",
        subtitleDurationSec: 4.5,
        choices: [
          {
            id: "zoya_share_credit_tariq",
            label: "Call Tariq up to share stage credit for the repaired rig.",
            relationshipDelta: 12,
            worldFlag: "showcase_credit_shared_tariq",
            missionAction: "share_credit_tariq",
            replyText:
              "That will make his whole week, even if he pretends to hate holding a microphone. Calling him up now.",
          },
          {
            id: "zoya_ask_present",
            label: "Ask Zoya to lead the presentation while we keep the crowd rolling.",
            relationshipDelta: 8,
            worldFlag: "showcase_presented_by_zoya",
            missionAction: "ask_zoya_present",
            replyText:
              "Gladly. Clean intro, honest credit for everyone who pitched in, and then we let people enjoy the evening.",
          },
        ],
      },
    ],
  },
  {
    id: "npc_naveed",
    name: "Naveed Ansari",
    role: "Cafeteria Proprietor",
    age: 38,
    hometown: "Rawalpindi",
    district: "h12_campus_core",
    position: [205.5, 0.0, 324.5],
    yawRad: 2.18,
    shirtColor: "#6e563f",
    pantsColor: "#282725",
    modelKey: "man_worker",
    wardrobeBrief:
      "Clean charcoal work apron over a light rolled-sleeve cotton shirt, sensible leather shoes, and a folded counter towel.",
    personalityNotes:
      "Remembers regular orders without writing them down, offers gentle teasing that never embarrasses anyone, quietly looking forward to a calm evening.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Step northeast onto Knowledge Commons Plaza for Bilal's bike bay and Tariq's table, walk north toward Civic Hall and the Athletics Sports Lawn, or head west to the Mehr Bazaar Connector.",
    greeting: "Half sugar, strong patti, right? Sit down for two minutes before your next lecture.",
    dialogueLines: [
      "Every semester starts loud and settles into the same rhythm by four o'clock: one kettle on low flame, three tables arguing over group projects.",
      "If Hira sent you hunting for her futsal player, they just poured a fresh cup of chai by the shaded bench.",
      "Your call whether you pull them back to the grass now or let them finish their cup in peace.",
    ],
    relationshipGreetings: {
      warm: "Kettle just boiled. Fresh cup is on the house whenever the rush slows down.",
      neutral: "Welcome back. Samosas came out two minutes ago.",
      cool: "Easy around the counter, please. Everyone gets served faster when nobody shouts.",
    },
    dialogueNodes: [
      {
        id: "naveed_m04_break",
        speaker: "Naveed Ansari",
        localizationKey: "npc.naveed.m04_break",
        text: "Hira's futsal regular only just sat down with a hot cup after three hours in the lab. Want me to wave them over, or let them finish their break?",
        urduDraftText:
          "Hira ka player abhi lab se aakar chai lekar baitha hai. Bula doon ya sukoon se cup khatam karne dein?",
        subtitleDurationSec: 5.2,
        choices: [
          {
            id: "naveed_respect_break",
            label: "Let them finish their chai. We can play compact four-a-side.",
            relationshipDelta: 10,
            worldFlag: "m04_respected_cafeteria_break",
            replyText:
              "Good sense. Tell Hira I said a rested player next match beats a cranky one today.",
          },
          {
            id: "naveed_interrupt_break",
            label: "Wave them over kindly. Hira really needs a full five-a-side.",
            relationshipDelta: -4,
            worldFlag: "m04_interrupted_cafeteria_break",
            replyText:
              "Alright, I will pour it into a paper cup for the walk. Do not make a habit of stealing my quiet customers.",
          },
        ],
      },
    ],
  },
]);

export function getStoryNpcById(npcId: string): StoryNpc | undefined {
  return STORY_NPCS.find((npc) => npc.id === npcId);
}
