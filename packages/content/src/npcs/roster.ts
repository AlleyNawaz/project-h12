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

export const CampusStaffRoleSchema = z.enum([
  "lecturer",
  "professor",
  "nurse",
  "coach",
  "shuttle_driver",
  "cafeteria_staff",
  "admin_staff",
]);
export type CampusStaffRole = z.infer<typeof CampusStaffRoleSchema>;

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
  staffRole: CampusStaffRoleSchema.optional(),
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
    position: [218.0, 0.0, 317.5],
    yawRad: 2.35,
    shirtColor: "#425846",
    pantsColor: "#2d3238",
    modelKey: "man_casual",
    wardrobeBrief: "Loose olive cotton shirt with rolled cuffs, dark jeans, and a worn canvas backpack.",
    personalityNotes:
      "Practical builder who is quick with self-deprecating humor once relaxed, but clearly uncomfortable asking anyone for a favor.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Take the road west past NUST Central Library toward SEECS to reach Sana's workshop at the Mehr Bazaar Connector, or walk southwest across the tiles to Naveed's Chai & Courtyard Canteen.",
    greeting: "Hey. If you have a minute, I promise this is not another half-baked circuit board.",
    dialogueLines: [
      "The tilt bracket on our society showcase frame snapped right before setup. Classic timing.",
      "Sana Mirza over by the Mehr Bazaar workshop near SEECS cut a replacement steel mount for us, and I cannot leave these power leads unattended.",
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
        text: "I hate asking, honestly. The aluminum joint on our showcase frame cracked clean through, and Sana already finished a machined spare at the Mehr Bazaar connector near SEECS.",
        urduDraftText:
          "Yaar, maangte hue ajeeb lagta hai, par showcase frame ka bracket toot gaya hai. Sana ne SEECS ke qareeb Mehr Bazaar workshop par naya piece tayar rakha hai.",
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
        text: "Sana's desk is right at the Mehr Bazaar connector beside SEECS. Grab the bracket, cut back clean past NUST Central Library, and we bolt it right here.",
        subtitleDurationSec: 4.8,
      },
      {
        id: "tariq_untimed_brief",
        speaker: "Tariq Ilyas",
        localizationKey: "npc.tariq.untimed_brief",
        text: "Sana knows it is under the society name. Bring it back whenever you pass NUST Central Library Plaza and we will assemble the display together.",
        subtitleDurationSec: 4.5,
      },
      {
        id: "tariq_m04_study",
        speaker: "Tariq Ilyas",
        localizationKey: "npc.tariq.m04_study",
        text: "Hira sent you, right? Tell her I have two control-systems problems left, then I am jogging straight to the Sports Complex.",
        urduDraftText:
          "Hira ne bheja hai na? Usey kehna bas do sawal rehte hain, phir seedha Sports Complex pahunch raha hoon.",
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
      "Follow Scholars Avenue straight north past NUST Main Office, Jinnah Auditorium, and S3H to reach the Sports Complex, or ride southwest out to the off-campus South Ring Quarry Arena once you finish your warm-up loop.",
    greeting: "Check tire pressure before you turn the key. Saves fuel and saves your rims.",
    dialogueLines: [
      "Good bike, quiet engine. Most new riders rush the first straight past NUST Main Office and grab the front brake too hard.",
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
        text: "If you are taking one of the motorcycles out on campus, do the short closed loop with me first. Straight brake check toward NUST Main Office, one sweeping left, then park clean.",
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
    position: [209.5, 0.0, 316.5],
    yawRad: 1.91,
    shirtColor: "#8f5542",
    pantsColor: "#2e2b29",
    modelKey: "woman_casual",
    wardrobeBrief:
      "Structured terracotta kurta, straight dark trousers, individually draped woven dupatta, and a hardbound A5 sketchbook.",
    personalityNotes:
      "Observant about proportion and daylight, blunt when framing or craft is careless, deeply appreciative of patient work.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "NUST Central Library Plaza opens right in front of the colonnade here. Walk north along Scholars Avenue to frame NUST Main Office and Jinnah Auditorium, or head west toward Concordia 2 and SADA for quieter shaded facades.",
    greeting: "Stand two steps left. The shadow line on the travertine makes more sense from there.",
    dialogueLines: [
      "Half the photos posted from this campus are tilted phone snaps taken without checking the cornice line.",
      "I need three clean public-space reference frames for our student exhibition: NUST Central Library facade, NUST Main Office colonnade, and the SADA courtyard.",
      "Keep to open public courtyards only, face each building squarely in Photo Mode, and bring the set back so we can pick where to hang them.",
    ],
    missionId: "m03_place_worth_drawing",
    relationshipGreetings: {
      warm: "You actually check your verticals now. That puts you ahead of half my studio section at SADA.",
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
              "NUST Central Library facade, NUST Main Office colonnade, and the SADA courtyard. Point the lens straight at the facade, not into a tree trunk.",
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
            label: "Hang them by NUST Central Library so everyone walking past sees them.",
            relationshipDelta: 10,
            worldFlag: "amina_venue_knowledge_commons",
            replyText:
              "Good call. More foot traffic from outside SADA, and the library stone arcade keeps the glare off the prints.",
          },
          {
            id: "amina_venue_atelier_courtyard",
            label: "Set them in the SADA courtyard where people linger.",
            relationshipDelta: 8,
            worldFlag: "amina_venue_atelier_courtyard",
            replyText:
              "Quieter light, better space to step back and read the drawings. I will book two easels under the SADA overhang.",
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
      "Head straight south down Scholars Avenue past S3H, NUST Medical Centre, Jinnah Auditorium, and NUST Main Office to get back to NUST Central Library Plaza and Naveed's Chai & Courtyard Canteen.",
    greeting: "Five minutes to kickoff and half my squad is either debugging or buying samosas.",
    dialogueLines: [
      "Before you say you just walked past, yes, I do need a hand rounding up the five-a-side roster.",
      "Tariq is buried in notes back by NUST Central Library Plaza, and our winger is probably still sitting at Naveed's cafeteria kiosk.",
      "Check in on Tariq, decide whether to drag our winger off their chai break or let them rest, then get back here to the Sports Complex for the drill.",
    ],
    missionId: "m04_five_minutes_match",
    relationshipGreetings: {
      warm: "Look who actually shows up on time. Next match at Sports Complex you are taking first kickoff.",
      neutral: "Cones are already down. Five-a-side runs faster when everyone moves.",
      cool: "We played short-handed anyway. Good cardio, honestly.",
    },
    dialogueNodes: [
      {
        id: "hira_intro",
        speaker: "Hira Shah",
        localizationKey: "npc.hira.intro",
        text: "We have five minutes before the Sports Complex lawn fills up. Grab Tariq from his study bench, check Naveed's kiosk for our missing winger, and sprint back.",
        urduDraftText:
          "Paanch minute hain match shuru hone mein. Tariq ko bulao, Naveed ke kiosk par check karo, aur jaldi wapas Sports Complex lawn par aao.",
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
        text: "Full roster or compact four-a-side, either way we get ten clean minutes on the Sports Complex turf before sunset.",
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
      "Take the connector road east past SEECS to get back to NUST Central Library Plaza, or continue west from Mehr Bazaar Connector to reach Concordia 2.",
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
    position: [4950.0, 0.0, 4892.0],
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
      "Exit the South Ring Quarry Arena gate and follow the perimeter road northeast to return to Concordia 2, SEECS, the Mehr Bazaar Connector, and NUST Central Library Plaza.",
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
      "Follow the eastbound walkway past the Mehr Bazaar Connector and SEECS to reach NUST Main Office and NUST Central Library Plaza, or head southwest from Concordia 2 toward the South Ring Quarry Arena.",
    greeting: "Before you ask, no, I am not mediating the sound team's argument again. Tell me what you actually need.",
    dialogueLines: [
      "Concordia 2 is finally set, and the evening showcase actually looks like something worth attending.",
      "Once Tariq's repaired display is brought over and staged at the NUST Main Office terrace, we are ready to open the microphones.",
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
        text: "You helped pull half of tonight's showcase together already. Help me bring Tariq's repaired display to the NUST Main Office terrace stage and we can open the evening cleanly.",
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
              "Thank you. Pick up the repaired rig from the NUST Central Library Plaza table, set it at the terrace stage, and tell me how you want the introduction handled.",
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
      "Step northeast onto NUST Central Library Plaza for Bilal's bike bay and Tariq's table, walk north toward NUST Main Office, Jinnah Auditorium, and the Sports Complex, or head west toward SEECS and the Mehr Bazaar Connector.",
    greeting: "Half sugar, strong patti, right? Sit down for two minutes before your next lecture.",
    dialogueLines: [
      "Every semester starts loud and settles into the same rhythm by four o'clock: one kettle on low flame, three tables arguing over group projects.",
      "If Hira sent you hunting for her futsal player, they just poured a fresh cup of chai by the shaded bench.",
      "Your call whether you pull them back to the Sports Complex now or let them finish their cup in peace.",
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
        text: "Hira's futsal regular only just sat down with a hot cup after three hours in the SEECS lab. Want me to wave them over, or let them finish their break?",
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

export const FACULTY_AND_STAFF_NPCS: readonly StoryNpc[] = StoryNpcSchema.array().parse([
  {
    id: "staff_dr_kamran",
    name: "Dr. Kamran Siddiqui",
    role: "Lecturer, SEECS",
    staffRole: "lecturer",
    age: 36,
    hometown: "Lahore",
    district: "h12_campus_core",
    position: [22.0, 0.0, 276.0],
    yawRad: 1.57,
    shirtColor: "#334155",
    pantsColor: "#1f2937",
    modelKey: "man_suit",
    wardrobeBrief:
      "Tailored charcoal blazer over a crisp light blue button-down shirt, leather satchel, and faculty ID lanyard.",
    personalityNotes:
      "Patient systems lecturer who pushes students to test edge cases before demo day and remembers every capstone project diagram.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "Walk east from SEECS along the connector toward NUST Central Library Plaza and NUST Main Office, or head north toward SCEE, IGIS, and Concordia 1.",
    greeting: "Before you push that lab demo live, tell me how it behaves when the sensor drops out.",
    dialogueLines: [
      "Afternoon project reviews at SEECS run smoothly when teams test their wiring outdoors in daylight instead of five minutes before grading.",
      "Several final-year groups are coordinating with students from SMME and SCEE on autonomous campus shuttles and solar telemetry.",
      "If you are looking for Tariq's showcase hardware or Sana's workshop, the Mehr Bazaar Connector sits just north of the SEECS lawn.",
    ],
    relationshipGreetings: {
      warm: "Good to see you back at SEECS. Your debugging habits are rubbing off on the junior lab section.",
      neutral: "Office hours wrap up before five. Bring a clear problem statement if you stop by.",
      cool: "Shortcuts in lab testing always show up during the live presentation. Take the time to verify.",
    },
    dialogueNodes: [
      {
        id: "kamran_briefing",
        speaker: "Dr. Kamran Siddiqui",
        localizationKey: "staff.kamran.briefing",
        text: "Welcome outside SEECS. Are you sitting in on the embedded systems briefing or checking how the society showcase projects are coming along?",
        urduDraftText:
          "SEECS ke bahar khush aamdeed. Kya aap embedded systems briefing mein aa rahe hain ya showcase projects dekhne aaye hain?",
        subtitleDurationSec: 5.0,
        choices: [
          {
            id: "kamran_ask_project_tips",
            label: "Any practical advice for the evening engineering showcase?",
            nextNodeId: "kamran_advice",
            relationshipDelta: 6,
            worldFlag: "staff_kamran_briefed",
            replyText:
              "Label every cable, carry spare fuses, and explain the design in plain language so guests from NBS and S3H can follow right away.",
          },
          {
            id: "kamran_ask_directions",
            label: "Just checking the route back toward NUST Central Library.",
            relationshipDelta: 2,
            replyText:
              "Follow the main walkway east from SEECS. You will pass the shaded lawn and reach NUST Central Library Plaza in a few minutes.",
          },
        ],
      },
      {
        id: "kamran_advice",
        speaker: "Dr. Kamran Siddiqui",
        localizationKey: "staff.kamran.advice",
        text: "Solid engineering speaks for itself when the demo stays reliable. Stop by the SEECS courtyard whenever you want feedback on a prototype.",
        subtitleDurationSec: 4.5,
      },
    ],
  },
  {
    id: "staff_prof_mehreen",
    name: "Prof. Mehreen Fatima",
    role: "Faculty Advisor, NUST Central Library",
    staffRole: "professor",
    age: 42,
    hometown: "Islamabad",
    district: "h12_campus_core",
    position: [206.5, 0.0, 304.0],
    yawRad: 1.45,
    shirtColor: "#4b5563",
    pantsColor: "#1f2428",
    modelKey: "woman_suit",
    wardrobeBrief:
      "Structured slate jacket over an understated cream kurta, draped pashmina shawl, reading glasses on a thin cord, and a bound faculty handbook.",
    personalityNotes:
      "Calm, well-organized academic advisor who welcomes both incoming Pakistani students and international exchange visitors with practical guidance.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "NUST Central Library sits directly behind this plaza. Follow Scholars Avenue north for NUST Main Office, Jinnah Auditorium, NUST Medical Centre, and S3H, or walk west toward SEECS and NBS.",
    greeting: "Welcome to NUST Central Library Plaza. Let me know if you need orientation notes or quiet reading hours.",
    dialogueLines: [
      "Every semester we help new cohorts and exchange students from abroad map out NUST Central Library, SNS, NBS, and Jinnah Auditorium before midterms.",
      "The ground-floor reading rooms stay quiet until late evening, while group tables outside on the plaza are where project societies compare notes.",
      "If you are assisting Amina with architectural photographs, the late afternoon light across the library travertine is worth waiting for.",
    ],
    relationshipGreetings: {
      warm: "Always a pleasure seeing you on the plaza. The reading terrace is calm this hour.",
      neutral: "Good afternoon. Let me know if you need help locating a department or seminar hall.",
      cool: "Please keep conversations measured near the library doors so students inside can concentrate.",
    },
    dialogueNodes: [
      {
        id: "mehreen_orientation",
        speaker: "Prof. Mehreen Fatima",
        localizationKey: "staff.mehreen.orientation",
        text: "NUST Central Library anchors the southern end of Scholars Avenue. Would you like a quick campus orientation or reading-room hours?",
        urduDraftText:
          "NUST Central Library Scholars Avenue ke junoobi siray par hai. Kya aap ko campus orientation ya library timing chahiye?",
        subtitleDurationSec: 5.0,
        choices: [
          {
            id: "mehreen_campus_map",
            label: "Walk me through the key landmarks along Scholars Avenue.",
            nextNodeId: "mehreen_landmarks",
            relationshipDelta: 6,
            worldFlag: "staff_mehreen_oriented",
            replyText:
              "Head north past NUST Main Office and Jinnah Auditorium. Continue straight for NUST Medical Centre, S3H, and the Sports Complex, while SEECS and SADA sit to the west.",
          },
          {
            id: "mehreen_library_hours",
            label: "Just checking if the study terrace stays open for evening prep.",
            relationshipDelta: 4,
            replyText:
              "The outdoor study steps stay lit well into the evening, and Naveed's Courtyard Canteen sits right around the south corner for tea.",
          },
        ],
      },
      {
        id: "mehreen_landmarks",
        speaker: "Prof. Mehreen Fatima",
        localizationKey: "staff.mehreen.landmarks",
        text: "Take your time walking the avenues. Between SNS, ASAB, SCME, and Concordia 1, every part of Sector H-12 has its own pace.",
        subtitleDurationSec: 4.6,
      },
    ],
  },
  {
    id: "staff_nurse_ayesha",
    name: "Nurse Ayesha Rehman",
    role: "Clinical Nurse, NUST Medical Centre",
    staffRole: "nurse",
    age: 31,
    hometown: "Peshawar",
    district: "h12_campus_core",
    position: [218.5, 0.0, 118.0],
    yawRad: 1.57,
    shirtColor: "#e2e8f0",
    pantsColor: "#334155",
    modelKey: "woman_formal",
    wardrobeBrief:
      "Crisp pale clinical scrub coat over neat dark trousers, clean white dupatta pinned securely, comfortable clinic shoes, and a stethoscope.",
    personalityNotes:
      "Warm, attentive clinical nurse who emphasizes hydration, heat safety, and steady rest during exam weeks without ever lecturing.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "NUST Medical Centre sits along Scholars Avenue between Jinnah Auditorium to the south and S3H and the Sports Complex to the north.",
    greeting: "Assalam-o-Alaikum. Checking in from the NUST Medical Centre desk. Remember to carry water if you are crossing campus on foot.",
    dialogueLines: [
      "Between NSHS, ASAB, and the Sports Complex, we see plenty of students who forget lunch or skip water during afternoon matches.",
      "Our walk-in triage desk at NUST Medical Centre handles routine check-ins, minor sprains, and campus wellness guidance all day.",
      "If you are sprinting across campus or riding the hills in monsoon weather, take five minutes to cool down and check your footing.",
    ],
    relationshipGreetings: {
      warm: "Good to see you looking well rested today. Keep a water bottle handy if you are heading to the Sports Complex.",
      neutral: "Welcome by NUST Medical Centre. Let us know if you or a classmate need a routine check-in.",
      cool: "Please keep the clinic entrance clear for shuttle drop-offs and students visiting triage.",
    },
    dialogueNodes: [
      {
        id: "ayesha_wellness",
        speaker: "Nurse Ayesha Rehman",
        localizationKey: "staff.ayesha.wellness",
        text: "Long afternoon across H-12? Stop for a quick wellness check or grab a reminder on hydration before heading up to the Sports Complex.",
        urduDraftText:
          "H-12 mein lamba din guzra hai? Sports Complex jaane se pehle thoda paani pi lein aur araam se chalein.",
        subtitleDurationSec: 4.8,
        choices: [
          {
            id: "ayesha_check_tips",
            label: "Appreciate it. Any tips for staying sharp during long campus walks?",
            nextNodeId: "ayesha_advice",
            relationshipDelta: 6,
            worldFlag: "staff_ayesha_wellness_checked",
            replyText:
              "Steady hydration, shade along the colonnades at midday, and a real snack from Concordia 1 or Naveed's canteen instead of running only on tea.",
          },
          {
            id: "ayesha_thanks",
            label: "Doing well today, thank you for keeping the clinic running.",
            relationshipDelta: 4,
            replyText:
              "Glad to hear it. Our door along Scholars Avenue is always open if anyone needs first aid or a quiet place to catch their breath.",
          },
        ],
      },
      {
        id: "ayesha_advice",
        speaker: "Nurse Ayesha Rehman",
        localizationKey: "staff.ayesha.advice",
        text: "Take care of your knees on the steep footpaths, and tell Coach Salman we sent over fresh ice packs for the futsal court.",
        subtitleDurationSec: 4.5,
      },
    ],
  },
  {
    id: "staff_coach_salman",
    name: "Coach Salman Mir",
    role: "Athletics Coach, Sports Complex",
    staffRole: "coach",
    age: 38,
    hometown: "Quetta",
    district: "h12_campus_core",
    position: [217.0, 0.0, 8.0],
    yawRad: -1.45,
    shirtColor: "#1e40af",
    pantsColor: "#1f2937",
    modelKey: "man_adventurer",
    wardrobeBrief:
      "Breathable cobalt track jacket with subtle piping, athletic trousers, running trainers, and a stopwatch lanyard.",
    personalityNotes:
      "Encouraging athletics coach who prizes clean warm-ups, fair teamwork, and keeping campus sports welcoming to newcomers.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "You are right outside the Sports Complex lawn. Walk south along Scholars Avenue to pass S3H, NUST Medical Centre, Jinnah Auditorium, and NUST Main Office, or head northwest toward Concordia 1.",
    greeting: "Loose shoulders, steady breathing. Two warm-up laps beat one pulled hamstring every single time.",
    dialogueLines: [
      "We run evening futsal, basketball, and track intervals here at the Sports Complex as soon as the afternoon lectures let out.",
      "Hira's computer science squad practically lives on the north turf, and exchange students from S3H and SEECS join the pickup rotations most evenings.",
      "Keep all competitive motorsport and sparring strictly off campus at the South Ring Quarry; here on the Sports Complex track we stick to athletics and fair play.",
    ],
    relationshipGreetings: {
      warm: "Strong stride today. Whenever you want to clock a clean track interval, my stopwatch is ready.",
      neutral: "Courts are swept and lines are fresh. Warm up properly before jumping into a match.",
      cool: "Respect the court schedule and share the track lanes. Everyone gets their turn.",
    },
    dialogueNodes: [
      {
        id: "salman_challenge",
        speaker: "Coach Salman Mir",
        localizationKey: "staff.salman.challenge",
        text: "Welcome to the Sports Complex. Looking to run a quick warm-up circuit around the courts or check in on Hira's futsal drill?",
        urduDraftText:
          "Sports Complex mein khush aamdeed. Kya aap warm-up circuit lagana chahte hain ya Hira ki futsal drill dekhne aaye hain?",
        subtitleDurationSec: 4.9,
        choices: [
          {
            id: "salman_accept_warmup",
            label: "Give me the warm-up pacing pointers for the Sports Complex track.",
            nextNodeId: "salman_pacing",
            relationshipDelta: 6,
            worldFlag: "staff_salman_track_briefed",
            replyText:
              "Start at an easy jog past S3H, open your stride along the straight, and cool down with a brisk walk so your stamina bounces back cleanly.",
          },
          {
            id: "salman_just_visiting",
            label: "Just checking out the courts before evening classes wrap up.",
            relationshipDelta: 3,
            replyText:
              "Anytime. Hira is setting cones just north of here if you want to hop into a friendly five-a-side.",
          },
        ],
      },
      {
        id: "salman_pacing",
        speaker: "Coach Salman Mir",
        localizationKey: "staff.salman.pacing",
        text: "Consistency wins over reckless sprints. Drop by the Sports Complex whenever you want to run drills with the athletics crew.",
        subtitleDurationSec: 4.4,
      },
    ],
  },
  {
    id: "staff_ustad_rashid",
    name: "Ustad Rashid Mahmood",
    role: "Electric Shuttle Operator, Scholars Avenue",
    staffRole: "shuttle_driver",
    age: 46,
    hometown: "Rawalpindi",
    district: "h12_campus_core",
    position: [221.5, 0.0, 289.5],
    yawRad: 0.45,
    shirtColor: "#3f6212",
    pantsColor: "#27272a",
    modelKey: "man_worker",
    wardrobeBrief:
      "Neat olive-grey campus transit collared shirt with reflective trim, dark trousers, sturdy driving shoes, and a laminated shuttle timetable.",
    personalityNotes:
      "Steady, punctual electric shuttle operator who knows every campus shortcut, watches out for pedestrians in rain, and takes quiet pride in smooth braking.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "This is the NUST Central Library Shuttle Stop along Scholars Avenue. The electric shuttle loop connects NUST Main Office, Jinnah Auditorium, NUST Medical Centre, S3H, Sports Complex, SEECS, and Concordia 1.",
    greeting: "Assalam-o-Alaikum. Battery is charged to ninety-eight percent and the next Scholars Avenue loop leaves on the chime.",
    dialogueLines: [
      "The campus electric shuttle runs a calm clockwise loop linking NUST Central Library, NUST Main Office, Jinnah Auditorium, NUST Medical Centre, S3H, and the Sports Complex.",
      "During monsoon showers and midday heat, students from SMME, SCME, and SEECS rely on the covered stops so nobody has to sprint across wet asphalt.",
      "Always give pedestrians right of way at zebra crossings near NUST Central Library Plaza, especially right on the hour when lectures let out.",
    ],
    relationshipGreetings: {
      warm: "Salam, friend. Smooth driving out there today, you always read the crossings early.",
      neutral: "Shuttle loop is running right on schedule along Scholars Avenue.",
      cool: "Keep the shuttle pull-in bay clear so students can board safely from the curb.",
    },
    dialogueNodes: [
      {
        id: "rashid_shuttle_loop",
        speaker: "Ustad Rashid Mahmood",
        localizationKey: "staff.rashid.shuttle_loop",
        text: "Waiting on the electric shuttle? I run the Scholars Avenue loop from NUST Central Library up to Jinnah Auditorium, NUST Medical Centre, and the Sports Complex.",
        urduDraftText:
          "Electric shuttle ka intezar hai? Yeh loop NUST Central Library se Jinnah Auditorium, NUST Medical Centre aur Sports Complex tak chalta hai.",
        subtitleDurationSec: 5.2,
        choices: [
          {
            id: "rashid_route_stops",
            label: "Walk me through the main campus shuttle stops.",
            nextNodeId: "rashid_stops_detail",
            relationshipDelta: 6,
            worldFlag: "staff_rashid_route_learned",
            replyText:
              "Stop one is right here outside NUST Central Library, then NUST Main Office, Jinnah Auditorium, NUST Medical Centre, S3H, and the Sports Complex turnaround before sweeping back past SEECS.",
          },
          {
            id: "rashid_safe_travels",
            label: "Just saying salam before I head out on foot.",
            relationshipDelta: 4,
            replyText:
              "Wa-Alaikum-Assalam. Watch the roundabout by NUST Main Office and enjoy the walk.",
          },
        ],
      },
      {
        id: "rashid_stops_detail",
        speaker: "Ustad Rashid Mahmood",
        localizationKey: "staff.rashid.stops_detail",
        text: "Electric motors are quiet, so always check both sides before stepping off the sidewalk. Safe travels across H-12.",
        subtitleDurationSec: 4.5,
      },
    ],
  },
  {
    id: "staff_rashida_bibi",
    name: "Rashida Bibi",
    role: "Dining Counter Lead, Concordia 1",
    staffRole: "cafeteria_staff",
    age: 44,
    hometown: "Gilgit",
    district: "h12_campus_core",
    position: [-18.0, 0.0, -158.0],
    yawRad: 0.15,
    shirtColor: "#9a3412",
    pantsColor: "#292524",
    modelKey: "woman_casual",
    wardrobeBrief:
      "Warm brick-toned cotton kameez with a clean cream kitchen apron, neatly pinned printed dupatta, and practical cushioned shoes.",
    personalityNotes:
      "Efficient, gracious dining hall lead who keeps lunch lines moving smoothly at Concordia 1 and makes sure homesick first-years eat a warm meal.",
    languageReviewStatus: "draft_pending_reviewer",
    directionsHint:
      "You are on the Concordia 1 south terrace. Walk southwest to reach SADA, head south past IGIS and SCEE toward SEECS and NUST Central Library, or go east toward the Sports Complex.",
    greeting: "Assalam-o-Alaikum, beta. Fresh daal chawal and hot paratha rolls are coming out right now at Concordia 1.",
    dialogueLines: [
      "Between twelve-thirty and two, students pour into Concordia 1 from SADA, IGIS, SCEE, and the central lawns all at once.",
      "We keep a separate tea and snack counter moving fast so nobody misses an afternoon lab while waiting on a hot lunch tray.",
      "If you are over on the south spine near NUST Central Library, Naveed runs a good kettle too, though our afternoon biryani at Concordia 1 sells out first.",
    ],
    relationshipGreetings: {
      warm: "Welcome back to Concordia 1! Sit in the shade and eat properly before rushing to your next class.",
      neutral: "Lunch counter is open and tea is fresh. Take a tray whenever you are ready.",
      cool: "Please keep the serving queue orderly so everyone gets served before their one o'clock lecture.",
    },
    dialogueNodes: [
      {
        id: "rashida_dining",
        speaker: "Rashida Bibi",
        localizationKey: "staff.rashida.dining",
        text: "Welcome to Concordia 1 terrace. Have you eaten yet, or are you heading over toward SADA and the northern departments?",
        urduDraftText:
          "Concordia 1 par khush aamdeed. Khana kha liya ya abhi SADA aur departments ki taraf ja rahe hain?",
        subtitleDurationSec: 4.9,
        choices: [
          {
            id: "rashida_ask_menu",
            label: "What is popular at Concordia 1 during the lunch rush?",
            nextNodeId: "rashida_specials",
            relationshipDelta: 6,
            worldFlag: "staff_rashida_menu_asked",
            replyText:
              "Chicken pulao, fresh chapli roll, and cardamom chai go fastest. International exchange students usually ask for the grilled tikka wrap and mint chutney.",
          },
          {
            id: "rashida_greet_respectfully",
            label: "Just stopping by to say salam and appreciate the hospitality.",
            relationshipDelta: 5,
            replyText:
              "JazakAllah, always glad to see polite faces on the terrace. Come back whenever you need a warm meal.",
          },
        ],
      },
      {
        id: "rashida_specials",
        speaker: "Rashida Bibi",
        localizationKey: "staff.rashida.specials",
        text: "No student should study on an empty stomach. Pass my regards to Naveed if you walk down to NUST Central Library Plaza.",
        subtitleDurationSec: 4.5,
      },
    ],
  },
]);

export const ALL_NAMED_CAMPUS_NPCS: readonly StoryNpc[] = [
  ...STORY_NPCS,
  ...FACULTY_AND_STAFF_NPCS,
];

export function getStoryNpcById(npcId: string): StoryNpc | undefined {
  return STORY_NPCS.find((npc) => npc.id === npcId);
}

export function getNamedCampusNpcById(npcId: string): StoryNpc | undefined {
  return ALL_NAMED_CAMPUS_NPCS.find((npc) => npc.id === npcId);
}
