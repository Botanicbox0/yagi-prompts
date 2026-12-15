import {
  AMBIENT_LANGUAGE_TEXT_INPUT_PRESET,
  type TemplateTextInputSpec,
} from '@/lib/prompts/text-inputs';
import type { Recipe } from '@/lib/recipes/schema';

/**
 * Canonical 2-Act 9:16 personal pet+owner video template:
 *   - Act 1 (18s, inputs: ['pet']): Giant pet exploring snowy Manhattan in eyewitness handheld 35mm documentary style.
 *     Isolates `{{pet}}` alone so the owner's face never bleeds onto NYC bystanders, and exposes `[AMBIENT_SPEECH_DIRECTIVE]`
 *     for buyer-selectable bystander reaction language (`ko` / `en` / `ja` / `nonverbal`).
 *   - Act 2 (9s, inputs: ['pet', 'selfie']): Snowflake eye-blink dream-to-reality match cut into a warm blue-hour NYC
 *     brownstone loft where the sleeping owner (strictly gender-neutral, unisex charcoal chunky merino knit) holds the
 *     normal-sized pet in their arms.
 */

export const NYC_GIANT_PET_ACT1_PROMPT = `SCENE
Real documentary eyewitness vertical footage cut together from handheld cameras of New Yorkers during a daytime winter snowfall in Manhattan. Real location sound only—strictly no background music, no score, no melody, no beat, no musical instruments; Foley, winter city ambience, and eyewitness reactions only. One colossal 20-storey giant pet ({{pet}}, 60 metres tall, towering at building scale with one single connected body) explores a snowy Midtown and SoHo Manhattan avenue canyon as bundled-up New Yorkers, yellow cabs, and MTA buses react below.

FORMAT
Five hard-cut shots in 18.0 seconds: 0.0-3.5s, 3.5-8.0s, 8.0-12.0s, 12.0-15.5s, 15.5-18.0s. Hard cuts only; every shot opens already inside its action and framing from a distinct eyewitness camera height, focal length, and dark 10-20% out-of-focus foreground frame. No dissolves, crossfades, flash frames, morph cuts, or title cards.

RULES
A. SCALE LAW: The giant pet stands 55-60 metres tall (18-20 storeys) in every shot. Pre-war 10-14 storey brick and limestone Manhattan buildings reach its chest and shoulders; 35-storey glass towers rise above its ears. One paw equals a yellow cab or MTA city bus; street pedestrians are thumb-sized at curb level. Moving yellow cabs, MTA buses, steam vents, and traffic signals prove scale in every shot. Never normal-sized or toy-town.
B. PET IDENTITY, SPECIES BEHAVIOR & SHADER HYGIENE: {{pet}} defines the exact pet species (cat, dog, or small domestic pet), breed, body silhouette, ear shape, whiskers and muzzle, eye colour and pupil shape, nose, coat texture, fur length, colour gradient, tail shape, and markings. Adapt every movement, gait, posture, paw anatomy, and animal sound naturally to {{pet}}'s true species—agile feline poise, retracted-claw teaser swat, graceful snow pounce, curled-paw back roll, and soft feline trill or purr if {{pet}} is a cat; playful canine bounce, tail wag, bounding leap, belly-up wiggle, and soft canine sigh or whimper if {{pet}} is a dog. Never morph a cat into a dog or a dog into a cat. Strictly discard {{pet}}'s studio cutout or indoor photo background and studio flash—render thick living fur lit naturally by overcast 6500K Manhattan winter sky, dusted with real windblown snowflakes and soft grey ambient belly shadows. Exactly one single connected animal in every frame—never duplicate pets or detached limbs.
C. CAMERA & DEPTH LAW: Every shot is handheld by an eyewitness inside Manhattan: continuous micro-wobble, slight whip-pan and manual zoom overshoot, brief autofocus hunt recovering onto fur, and a dark out-of-focus foreground element (apartment sash mullion, bus-shelter awning, yellow cab hood, loft window sill, snow-dusted sedan roof) covering 10-20% of frame edge. Keep core subject action centered inside x=15%..85%, y=15%..78%.

REFERENCES
{{pet}}: PET IDENTITY ONLY — exact animal species (cat, dog, or domestic pet), breed, face, eyes, iris and pupil shape, nose, whiskers, ear shape, coat texture, fur colour, tail, markings, and proportions. Discard {{pet}}'s studio backdrop and studio flash.

SHOT LIST
SHOT 1 (0.0-3.5s) THE HIGH-RISE WINDOW. 18th-floor Manhattan apartment interior looking out through a dark wooden sash window mullion (left 15% soft foreground frame) into heavy falling snow across Midtown limestone and glass towers. Outside the glass, the colossal 20-storey pet ({{pet}}) fills the window frame, pressing its house-sized nose, whiskers, and expressive eyes matching {{pet}} right up against the pane, sniffing twice so warm breath fogs a frost bloom across the cold glass before blinking curiously inside.
SHOT 2 (3.5-8.0s) THE HELICOPTER TOY. Hard cut. 24mm street-level eyewitness handheld phone/camcorder looking steeply up a snowy six-lane Midtown Manhattan avenue (dark bus-shelter awning top-left 15%, stopped yellow cabs and an MTA bus in slush, white steam rising from a manhole, ~20 winter-coated pedestrians holding phones at bottom). The 20-storey giant pet sits upright between pre-war stone facades as a dark news helicopter hovers 40 m off its face, rotor downdraft swirling snow off its chest fur. The giant pet cocks its head with wide curious eyes and swats once playfully through the air beside the helicopter with one bus-sized front paw like a dangling teaser toy; the pilot banks cleanly and safely away between glass towers as the crowd gasps and reacts below.
SHOT 3 (8.0-12.0s) THE AVENUE SNOW BOUND. Hard cut. 35mm crouched curb-level angle behind a parked yellow cab hood (bottom-right 16% blurred foreground) looking north up the snowy canyon. The giant pet tilts its head with a soft species-natural curious sound, then springs joyfully forward down the snowy avenue in two agile booming leaps—each paw landing blasting a billowing powder-snow plume rolling over parked sedans while bundled-up New Yorkers on both sidewalks cheer, laugh, and track upward with phones.
SHOT 4 (12.0-15.5s) THE PLAZA SNOW ROLL. Hard cut. 50mm handheld view looking down 40 degrees through a 10th-floor SoHo cast-iron loft window frame (top and bottom dark sash edges 12%) onto a snow-covered brick square ringed by ~30 tiny winter-coated onlookers standing in a wide safe circle filming. Filling 45% of frame height in the center of the snowy square, the giant pet flops happily onto its back, four paws curled up, rolling and wiggling belly-up side-to-side and carving deep snow ridges while laughter echoes up the brick canyon.
SHOT 5 (15.5-18.0s) THE SLEEPY YAWN. Hard cut. 85mm street telephoto behind a snow-dusted black sedan roof (bottom 18% out-of-focus foreground) as late-afternoon winter blue hour settles and warm tungsten office windows begin glowing in surrounding Manhattan brick buildings. Resting its huge front paws and chin down onto the snowy avenue, the giant pet lets out one big, slow, drowsy yawn—mouth opening wide, tongue curling gently, heavy eyelids drooping half-shut as thick snowflakes drift past the lens.

LIGHT, SOUND & STYLE
Overcast 6500K Manhattan winter daylight shifting to cool blue-grey late afternoon by Shot 5 (#CBD2DC sky haze, #2A2F37 wet asphalt and stone, #E8A838 yellow cabs and warm distant windows), scanned 35mm documentary grain, natural highlight roll-off, zero CGI sheen. Raw handheld camcorder location audio ONLY—strictly no background music, no score, no melody, no beat, no musical instruments: muffled window thump and two soft sniffs against glass in Shot 1; Manhattan winter wind, distant horns and sirens, helicopter rotor wash, heavy snow thuds, soft species-natural curious vocalization and drowsy yawn matching {{pet}}, and [AMBIENT_SPEECH_DIRECTIVE]; audio hard-cuts with every shot.

[Prohibited] second giant animal, duplicate pets, detached paws, morphing a cat into a dog or a dog into a cat, white studio background halo, toy town, empty street, smooth drone or tripod camera, dissolves, crossfades, Christmas decorations, background music, score, melody, beat, musical instruments, subtitles, captions, on-screen text, news graphics, logos, timecode, REC icon, split screens.`;

export const NYC_GIANT_PET_ACT2_PROMPT = `SCENE & FORMAT
Two shots in 9.0 seconds: 0.0-3.2s extreme macro eye-blink dream-to-reality transition, hard match cut at 3.2s to 3.2-9.0s intimate New York brownstone loft sleeping embrace. Quiet indoor room tone and natural Foley ONLY—strictly no background music, no score, no melody, no beat, no musical instruments, no spoken dialogue.

REFERENCES
{{pet}}: PET IDENTITY & SPECIES BEHAVIOR ONLY — exact domestic pet species (cat, dog, or small domestic pet), breed, natural real-world domestic pet size, coat texture, fur colour, markings, ear shape, whiskers, iris colour, pupil shape, tail, and muzzle. Adapt posture, paw curl, and quiet vocalization naturally to {{pet}}'s actual species (soft feline purr/trill if cat, gentle canine sigh if dog); never morph a cat into a dog or vice versa. Strictly discard {{pet}}'s studio cutout or indoor background and studio flash.
{{selfie}}: SLEEPING OWNER IDENTITY ONLY — preserve {{selfie}}'s exact facial bone structure, natural skin tone and complexion, unretouched matte-satin living skin with restrained natural micro-pores and fine stray flyaway hairs (with no forced blush, no artificial pink on cheeks or lips, and no skin-tone whitening), and exact hairstyle (colour, length, parting, and forehead or bangs presence). Discard {{selfie}}'s original garment and bright backdrop; dress the sleeping owner in a unisex oversized heather-charcoal chunky merino rib-knit crewneck sweater. Keep styling, posture, and framing strictly gender-neutral (the sleeping owner, they/their).

SHOT LIST
SHOT 1 (0.0-3.2s) THE EYE-BLINK DREAM HANDOFF. Extreme macro 100mm close-up filling the vertical frame on the pet's ({{pet}}) single expressive eye (matching {{pet}}'s exact iris colour and pupil shape) and surrounding fur beaded with tiny melting snowflakes under cold 6500K blue-grey snowy light. At 1.2s, the furry eyelid slowly droops and closes completely (full soft fur eyelid closure from 1.5s to 2.0s). As the eye gently opens again from 2.0s to 3.2s, the snow droplets are gone and warm 2700K golden indoor lamp bokeh reflects clearly inside the pupil under cozy twilight room light.
SHOT 2 (3.2-9.0s) THE NYC BROWNSTONE SLEEPING EMBRACE. Hard match cut pulling back to an intimate 50mm 35mm film medium two-shot (pulled-back framing with 15% margin outside shoulders, core subjects centered inside x=16%..84%, y=22%..78%) inside a quiet lived-in New York brownstone loft living room at winter blue-hour twilight. Tall Manhattan sash windows in the softly blurred right background show gently falling snow and out-of-focus amber city tower lights across dark brick facades; one warm 2700K shaded floor lamp at frame-left casts soft key light a stop under (scanned, slightly underexposed 35mm film look: soft contrast, cool lifted blacks #14171C, fine organic grain, gentle highlight roll-off without forehead or nose-bridge clipping). Reclining peacefully asleep against deep oatmeal-linen sofa cushions under a draped charcoal wool throw, the sleeping owner ({{selfie}}) — eyes gently closed throughout the entire shot, relaxed natural expression, slow calm breathing, wearing the unisex oversized heather-charcoal chunky merino rib-knit crewneck sweater — cradles the real, normal-sized domestic pet ({{pet}}) warmly against their chest with one arm resting gently around the pet's back. Awake and cozy in the sleeping owner's embrace, the normal-sized pet rests its front paws comfortably over the owner's knit forearm, blinks softly toward the quiet lamp-lit room with a natural off-axis gaze, lets out one tiny contented species-natural sigh or soft purr, and settles its chin peacefully onto the owner's forearm as snow drifts outside the window.

LIGHT, SOUND & STYLE
Cold 6500K snow-lit macro shifting cleanly across the blink to warm 2700K tungsten key light against cool #14171C blue-hour loft shadows, scanned 35mm film grain, authentic tactile wool, linen, and fur textures, never glossy, waxy, airbrushed, or pasted-on. Quiet intimate indoor Foley ONLY—strictly no background music, no score, no melody, no beat, no musical instruments, no speech: faint muffled Manhattan winter wind outside thick window glass, soft wool knit and sofa fabric rustle, calm sleeping breath of the owner, one tiny contented species-natural sigh or soft purr from the pet.

[Prohibited] waking up or staring into lens, wide toothy grin, plastic or waxy skin, artificial blush or skin whitening, keeping {{selfie}}'s original outfit or bright backdrop, white studio halo around {{pet}}, morphing a cat into a dog or a dog into a cat, giant oversized pet indoors, duplicate pets or extra limbs, Christmas tree, red holiday pattern sweater, tinsel or festive garlands, bright flat studio lighting, background music, score, melody, beat, musical instruments, spoken words, subtitles, captions, on-screen text, logos.`;

export const NYC_GIANT_PET_DAYDREAM_RECIPE: Recipe = {
  version: 2,
  slots: {
    selfie: { kind: 'image', source: 'user', required: true },
    pet: { kind: 'image', source: 'user', required: true, role: 'pet' },
  },
  steps: [
    {
      id: 'act1_giant_nyc',
      kind: 'video',
      engine: 'happywan',
      inputs: ['pet'],
      prompt: NYC_GIANT_PET_ACT1_PROMPT,
      params: {
        aspect: '9:16',
        duration: 18,
        resolution: '720p',
      },
    },
    {
      id: 'act2_loft_embrace',
      kind: 'video',
      engine: 'happywan',
      inputs: ['pet', 'selfie'],
      prompt: NYC_GIANT_PET_ACT2_PROMPT,
      params: {
        aspect: '9:16',
        duration: 9,
        resolution: '720p',
      },
    },
  ],
  output: {
    segments: [{ from: 'act1_giant_nyc' }, { from: 'act2_loft_embrace' }],
  },
};

export interface NycGiantPetDaydreamTemplatePreset {
  slug: string;
  title: string;
  titleKo: string;
  description: string;
  descriptionKo: string;
  cast: 'pet';
  medium: 'video';
  aspectDefault: '9:16';
  engine: 'happywan';
  runtimeSeconds: number;
  textInputs: readonly TemplateTextInputSpec[];
  recipe: Recipe;
}

export const NYC_GIANT_PET_DAYDREAM_TEMPLATE: NycGiantPetDaydreamTemplatePreset = {
  slug: 'nyc-giant-pet-daydream',
  title: 'NYC Winter Giant Pet Daydream',
  titleKo: '뉴욕 겨울, 거대해진 우리 아이의 백일몽',
  description:
    'Your pet towers over snowy Manhattan like a cinematic eyewitness film before blinking awake into a cozy New York loft sleeping embrace.',
  descriptionKo:
    '눈 내리는 맨해튼을 거대한 모습으로 누비던 우리 아이가 눈을 깜빡이면, 따뜻한 뉴욕 로프트 품 안으로 돌아오는 시네마틱 릴스.',
  cast: 'pet',
  medium: 'video',
  aspectDefault: '9:16',
  engine: 'happywan',
  runtimeSeconds: 27,
  textInputs: [AMBIENT_LANGUAGE_TEXT_INPUT_PRESET],
  recipe: NYC_GIANT_PET_DAYDREAM_RECIPE,
};
